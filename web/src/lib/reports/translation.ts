import "server-only";
import {
  describeError,
  getTaskModel,
  translateFullReport,
  translatePreliminaryReport,
  translateTexts,
  type UsageRecord,
} from "@sra/agents";
import {
  AgentOutputSchema,
  FullReportSchema,
  PreliminaryReportSchema,
  type FullReport,
  type PreliminaryReport,
} from "@sra/shared";
import { translatableSummary } from "@/lib/jobs/progress";
import { cachedTexts, localizeContent, type ReportLocale } from "@/lib/reports/localize";
import type { SupabaseClient } from "@supabase/supabase-js";
import { modelEnvForUser } from "@/lib/server/llm";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// Raporun arayüz dilindeki içeriği: gerekirse çevirir ve
// reports.translations[locale]'e yazar (ikinci açılışta tekrar çevrilmez).
// Rapor kullanıcının kendi oturumuyla okunur (RLS); yazma service role ile.
// Paylaşım linkinde (giriş yok) sunucu linki doğruladıktan sonra okuma da
// service role ile yapılır (asAdmin).
// Fikir başlığı ve ajan kartı özetleri de aynı girişte, translations[locale].texts
// altında saklanır (özel isimler translateTexts kuralıyla korunur).
// Model: getTaskModel("translation"): Claude seçiliyse FAST (Haiku), legacy'de
// ana zincir (Gemini Flash -> Flash-Lite -> Groq). Kullanılan
// modeller kayda ve sunucu loguna yazılır; arayüzde gösterilmez.
// Kullanıcı beklediği için bir deneme en fazla ATTEMPT_TIMEOUT_MS sürer
// (çeviri parçası Flash-Lite'ta birkaç saniye; Flash meşgulken 120 sn beklemesin).
const ATTEMPT_TIMEOUT_MS = 45_000;

export type TranslationOutcome =
  | { status: "ok"; kind: "full"; content: FullReport; translated: boolean; texts: Record<string, string> }
  | { status: "ok"; kind: "preliminary"; content: PreliminaryReport; translated: boolean; texts: Record<string, string> }
  | { status: "notFound" };

// Aynı rapor aynı anda iki kez çevrilmesin (iki sekme, React'in çift efekti)
const inFlight = new Map<string, Promise<TranslationOutcome>>();

export function ensureTranslation(
  reportId: string,
  locale: ReportLocale,
  /**
   * client: okuma için istek istemcisi (mobil Bearer); yazma her zaman service role ile.
   * userId: isteği yapan oturum kullanıcısı (Claude sadece izinli hesaplar için;
   * paylaşım linkinde yok -> legacy).
   */
  options: { asAdmin?: boolean; client?: SupabaseClient; userId?: string | null } = {},
): Promise<TranslationOutcome> {
  const key = `${reportId}:${locale}`;
  const running = inFlight.get(key);
  if (running) return running;
  const promise = translate(reportId, locale, options).finally(() => inFlight.delete(key));
  inFlight.set(key, promise);
  return promise;
}

async function translate(
  reportId: string,
  locale: ReportLocale,
  options: { asAdmin?: boolean; client?: SupabaseClient; userId?: string | null },
): Promise<TranslationOutcome> {
  const supabase = options.asAdmin ? createAdminClient() : (options.client ?? (await createClient()));
  const { data: row, error } = await supabase
    .from("reports")
    .select("id, kind, job_id, content, translations, pdf_paths, idea_versions ( ideas ( title ) )")
    .eq("id", reportId)
    .maybeSingle();
  if (error) throw new Error(`Rapor okunamadı: ${error.message}`);
  if (!row) return { status: "notFound" };

  const kind = row.kind === "full" ? "full" : row.kind === "preliminary" ? "preliminary" : null;
  const parsed =
    kind === "full"
      ? FullReportSchema.safeParse(row.content)
      : kind === "preliminary"
        ? PreliminaryReportSchema.safeParse(row.content)
        : null;
  if (!kind || !parsed?.success) return { status: "notFound" };

  const usage: UsageRecord[] = [];
  const started = Date.now();
  const model = getTaskModel(
    "translation",
    await modelEnvForUser(options.userId, "translate"),
    {
      onFallback: (e, from, to) =>
        console.warn(
          "[translate] model yedeğe geçti",
          JSON.stringify({ report: reportId, from: from.modelId, to: to.modelId, error: describeError(e).message.slice(0, 160) }),
        ),
      onUsage: (u) => usage.push(u),
      onRetry: (e, m, attempt, delayMs) =>
        console.warn(
          "[translate] yeniden deneniyor",
          JSON.stringify({ report: reportId, model: m.modelId, attempt, wait_s: delayMs / 1000, error: describeError(e).message.slice(0, 160) }),
        ),
    },
    { attemptTimeoutMs: ATTEMPT_TIMEOUT_MS },
  );

  const finish = async (language: string, translations: unknown) => {
    if (language === locale) return {};
    return cachedTexts(translations, locale) ?? (await translateShortTexts(supabase, row, translations, locale, model));
  };

  if (kind === "full") {
    const content = parsed.data as FullReport;
    const local = localizeContent(content, row.translations, locale, FullReportSchema);
    if (!local.needsTranslation) {
      const texts = await finish(content.language, row.translations);
      return { status: "ok", kind, content: local.content, translated: false, texts };
    }
    const result = await translateFullReport(content, locale, { model });
    const translations = await save(reportId, locale, row.translations, result, usage, started);
    const texts = await finish(content.language, translations);
    return { status: "ok", kind, content: result.report, translated: true, texts };
  }
  const content = parsed.data as PreliminaryReport;
  const local = localizeContent(content, row.translations, locale, PreliminaryReportSchema);
  if (!local.needsTranslation) {
    const texts = await finish(content.language, row.translations);
    return { status: "ok", kind, content: local.content, translated: false, texts };
  }
  const result = await translatePreliminaryReport(content, locale, { model });
  const translations = await save(reportId, locale, row.translations, result, usage, started);
  const texts = await finish(content.language, translations);
  return { status: "ok", kind, content: result.report, translated: true, texts };
}

type ShortTextRow = {
  id: string;
  job_id: string | null;
  pdf_paths: unknown;
  idea_versions: unknown;
};

/**
 * Fikir başlığı + ajan özetlerini çevirip önbelleğe yazar. Kurala uymayan
 * çeviride orijinal saklanır (sayfa aynı metni tekrar tekrar çevirmeye çalışmasın).
 * Başlık değiştiyse bu dilin eski PDF'i bırakılır (kapakta eski başlık kalmasın).
 */
async function translateShortTexts(
  supabase: SupabaseClient,
  row: ShortTextRow,
  translations: unknown,
  locale: ReportLocale,
  model: ReturnType<typeof getTaskModel>,
): Promise<Record<string, string>> {
  const version = row.idea_versions as { ideas: { title: string } | null } | null;
  const title = version?.ideas?.title ?? null;
  const wanted = new Set<string>(title ? [title] : []);
  if (row.job_id) {
    const { data: runs, error } = await supabase.from("agent_runs").select("output").eq("job_id", row.job_id);
    if (error) throw new Error(`Ajan çıktıları okunamadı: ${error.message}`);
    for (const run of runs ?? []) {
      const output = AgentOutputSchema.safeParse(run.output);
      if (output.success) translatableSummary(output.data).forEach((line) => wanted.add(line));
    }
  }
  const items = [...wanted].map((text, i) => ({ id: `x${i + 1}`, text }));
  const result = items.length ? await translateTexts(items, locale, { model }) : { texts: new Map<string, string>() };
  const texts = Object.fromEntries(items.map((item) => [item.text, result.texts.get(item.id) ?? item.text]));

  const all = (translations && typeof translations === "object" ? translations : {}) as Record<string, unknown>;
  const entry = (all[locale] && typeof all[locale] === "object" ? all[locale] : {}) as Record<string, unknown>;
  const update: Record<string, unknown> = { translations: { ...all, [locale]: { ...entry, texts } } };
  if (title && texts[title] !== title && row.pdf_paths && typeof row.pdf_paths === "object") {
    const paths = { ...(row.pdf_paths as Record<string, unknown>) };
    if (locale in paths) {
      delete paths[locale];
      update.pdf_paths = paths;
    }
  }
  const { error } = await createAdminClient().from("reports").update(update).eq("id", row.id);
  if (error) throw new Error(`Kısa metin çevirisi kaydedilemedi: ${error.message}`);
  return texts;
}

async function save(
  reportId: string,
  locale: ReportLocale,
  existing: unknown,
  result: { report: unknown; translated: number; kept: number },
  usage: UsageRecord[],
  started: number,
) {
  const models = [...new Set(usage.map((u) => `${u.provider.split(".")[0]}/${u.modelId}`))];
  const entry = {
    content: result.report,
    created_at: new Date().toISOString(),
    models,
    translated: result.translated,
    kept: result.kept,
  };
  const translations = { ...(existing && typeof existing === "object" ? existing : {}), [locale]: entry };
  const { error } = await createAdminClient().from("reports").update({ translations }).eq("id", reportId);
  if (error) throw new Error(`Çeviri kaydedilemedi: ${error.message}`);
  console.info(
    "[translate] rapor çevrildi",
    JSON.stringify({
      report: reportId,
      locale,
      models,
      calls: usage.length,
      translated: result.translated,
      kept: result.kept,
      duration_s: Math.round((Date.now() - started) / 100) / 10,
    }),
  );
  return translations;
}
