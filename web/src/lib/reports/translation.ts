import "server-only";
import {
  describeError,
  getModel,
  translateFullReport,
  translatePreliminaryReport,
  type UsageRecord,
} from "@sra/agents";
import { FullReportSchema, PreliminaryReportSchema, type FullReport, type PreliminaryReport } from "@sra/shared";
import { localizeContent, type ReportLocale } from "@/lib/reports/localize";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// Raporun arayüz dilindeki içeriği: gerekirse çevirir ve
// reports.translations[locale]'e yazar (ikinci açılışta tekrar çevrilmez).
// Rapor kullanıcının kendi oturumuyla okunur (RLS); yazma service role ile.
// Paylaşım linkinde (giriş yok) sunucu linki doğruladıktan sonra okuma da
// service role ile yapılır (asAdmin).
// Model: getModel("main") (Gemini Flash -> Flash-Lite -> Groq). Kullanılan
// modeller kayda ve sunucu loguna yazılır; arayüzde gösterilmez.
// Kullanıcı beklediği için bir deneme en fazla ATTEMPT_TIMEOUT_MS sürer
// (çeviri parçası Flash-Lite'ta birkaç saniye; Flash meşgulken 120 sn beklemesin).
const ATTEMPT_TIMEOUT_MS = 45_000;

export type TranslationOutcome =
  | { status: "ok"; kind: "full"; content: FullReport; translated: boolean }
  | { status: "ok"; kind: "preliminary"; content: PreliminaryReport; translated: boolean }
  | { status: "notFound" };

// Aynı rapor aynı anda iki kez çevrilmesin (iki sekme, React'in çift efekti)
const inFlight = new Map<string, Promise<TranslationOutcome>>();

export function ensureTranslation(
  reportId: string,
  locale: ReportLocale,
  options: { asAdmin?: boolean } = {},
): Promise<TranslationOutcome> {
  const key = `${reportId}:${locale}`;
  const running = inFlight.get(key);
  if (running) return running;
  const promise = translate(reportId, locale, options.asAdmin === true).finally(() => inFlight.delete(key));
  inFlight.set(key, promise);
  return promise;
}

async function translate(reportId: string, locale: ReportLocale, asAdmin: boolean): Promise<TranslationOutcome> {
  const supabase = asAdmin ? createAdminClient() : await createClient();
  const { data: row, error } = await supabase
    .from("reports")
    .select("id, kind, content, translations")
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
  const model = getModel(
    "main",
    process.env,
    (e, from, to) =>
      console.warn(
        "[translate] model yedeğe geçti",
        JSON.stringify({ report: reportId, from: from.modelId, to: to.modelId, error: describeError(e).message.slice(0, 160) }),
      ),
    (u) => usage.push(u),
    (e, m, attempt, delayMs) =>
      console.warn(
        "[translate] yeniden deneniyor",
        JSON.stringify({ report: reportId, model: m.modelId, attempt, wait_s: delayMs / 1000, error: describeError(e).message.slice(0, 160) }),
      ),
    { attemptTimeoutMs: ATTEMPT_TIMEOUT_MS },
  );

  if (kind === "full") {
    const content = parsed.data as FullReport;
    const local = localizeContent(content, row.translations, locale, FullReportSchema);
    if (!local.needsTranslation) return { status: "ok", kind, content: local.content, translated: false };
    const result = await translateFullReport(content, locale, { model });
    await save(reportId, locale, row.translations, result, usage, started);
    return { status: "ok", kind, content: result.report, translated: true };
  }
  const content = parsed.data as PreliminaryReport;
  const local = localizeContent(content, row.translations, locale, PreliminaryReportSchema);
  if (!local.needsTranslation) return { status: "ok", kind, content: local.content, translated: false };
  const result = await translatePreliminaryReport(content, locale, { model });
  await save(reportId, locale, row.translations, result, usage, started);
  return { status: "ok", kind, content: result.report, translated: true };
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
}
