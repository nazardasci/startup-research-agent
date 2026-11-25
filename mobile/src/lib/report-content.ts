import { scoreBand, type ScoreBand } from "@sra/agents/score";
import type { Locale } from "./translate";

// Saf yardımcılar: Supabase satırından rapor listesinde gösterilecek değerler.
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
