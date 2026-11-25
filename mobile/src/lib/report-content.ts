import { scoreBand, type ScoreBand } from "@sra/agents/score";
import type { Locale } from "./translate";

// Saf yardımcılar: Supabase satırından listede ve detayda gösterilecek değerler.
// Yeni bilgi üretilmez: puanı kod hesapladı (reports.score), metinler rapordan aynen.

export type ReportKind = "preliminary" | "full";

export type ReportRow = {
  id: string;
  kind: ReportKind;
  score: number | string | null;
  created_at: string;
  translations: unknown;
  content?: unknown;
  // reports -> idea_versions -> ideas (tekil ilişki; supabase-js nesne döndürür)
  idea_versions: { idea_id: string; ideas: { title: string } | null } | null;
};

export type ReportSummary = {
  id: string;
  kind: ReportKind;
  score: number | null;
  band: ScoreBand | null;
  createdAt: string;
  title: string | null;
};

export type ReportDetail = ReportSummary & {
  summary: string | null;
  /** Özetin yazıldığı dil; arayüz dilinden farklıysa çevirisi henüz yok */
  language: Locale | null;
};

const record = (value: unknown): Record<string, unknown> | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;

/** reports.translations[locale] */
const translationFor = (translations: unknown, locale: Locale) => record(record(translations)?.[locale]);

export function summarize(row: ReportRow, locale: Locale): ReportSummary {
  // numeric sütun metin olarak da gelebilir
  const score = row.score === null || row.score === "" ? null : Number(row.score);
  const valid = score !== null && Number.isFinite(score);
  const original = row.idea_versions?.ideas?.title ?? null;
  const texts = record(translationFor(row.translations, locale)?.texts);
  const translated = original !== null ? texts?.[original] : undefined;
  return {
    id: row.id,
    kind: row.kind,
    score: valid ? score : null,
    band: valid ? scoreBand(score) : null,
    createdAt: row.created_at,
    title: typeof translated === "string" ? translated : original,
  };
}

/** Ön raporda summary; detaylı raporda yönetici özeti bölümünün cümleleri */
function summaryText(kind: ReportKind, content: unknown): string | null {
  const c = record(content);
  if (!c) return null;
  if (kind === "preliminary") return typeof c.summary === "string" && c.summary.trim() ? c.summary : null;
  const sections = Array.isArray(c.sections) ? c.sections : [];
  const section = sections.map(record).find((s) => s?.id === "executive_summary");
  const paragraphs = Array.isArray(section?.paragraphs) ? section.paragraphs : [];
  const text = paragraphs
    .map((paragraph) =>
      (Array.isArray(paragraph) ? paragraph : [])
        .map((sentence) => record(sentence)?.text)
        .filter((t): t is string => typeof t === "string")
        .join(" "),
    )
    .filter(Boolean)
    .join("\n\n");
  return text || null;
}

const languageOf = (content: unknown): Locale | null => {
  const language = record(content)?.language;
  return language === "tr" || language === "en" ? language : null;
};

export function detail(row: ReportRow, locale: Locale): ReportDetail {
  const base = summarize(row, locale);
  const language = languageOf(row.content);
  if (language !== locale) {
    // Web'in önbelleğe aldığı çeviri varsa o (reports.translations[locale].content)
    const cached = translationFor(row.translations, locale)?.content;
    const summary = languageOf(cached) === locale ? summaryText(row.kind, cached) : null;
    if (summary) return { ...base, summary, language: locale };
  }
  return { ...base, summary: summaryText(row.kind, row.content), language };
}
