import { FullReportSchema, type FullReport } from "@sra/shared";
import { scoreBand, type ScoreBand } from "@sra/agents/score";
import { toReport, type ReportSnapshot } from "../../../web/src/lib/jobs/progress.ts";
import { localizeWithTexts } from "../../../web/src/lib/reports/localize.ts";
import type { Locale } from "./translate";

// Rapor ekranının saf modeli (test edilir). Web'deki getReport ile aynı kural:
// içerik arayüz dilindeyse olduğu gibi, değilse reports.translations[locale]
// önbelleği; ikisi de yoksa orijinal + needsTranslation (ekran çeviriyi başlatır).

export type FullReportView = {
  id: string;
  score: number;
  band: ScoreBand;
  content: FullReport;
  needsTranslation: boolean;
  createdAt: string;
  ideaId: string;
  ideaTitle: string;
};

export type ReportScreenData =
  | { kind: "full"; report: FullReportView }
  | { kind: "preliminary"; report: ReportSnapshot; ideaId: string; ideaTitle: string };

export type ReportScreenRow = Record<string, unknown> & {
  id: string;
  kind: string;
  score: number | string | null;
  content: unknown;
  translations: unknown;
  created_at: string;
  idea_versions: { idea_id: string; ideas: { title: string } | null } | null;
};

export function toReportScreen(row: ReportScreenRow, locale: Locale): ReportScreenData | null {
  if (!row.idea_versions) return null;
  const ideaId = row.idea_versions.idea_id;
  const title = row.idea_versions.ideas?.title ?? "";
  if (row.kind === "preliminary") {
    const report = toReport(row, locale);
    return report ? { kind: "preliminary", report, ideaId, ideaTitle: report.texts[title] ?? title } : null;
  }
  const parsed = FullReportSchema.safeParse(row.content);
  if (row.kind !== "full" || row.score === null || row.score === "" || !parsed.success) return null;
  const score = Number(row.score);
  if (!Number.isFinite(score)) return null;
  const local = localizeWithTexts(parsed.data, row.translations, locale, FullReportSchema);
  return {
    kind: "full",
    report: {
      id: row.id,
      score,
      band: scoreBand(score),
      content: local.content,
      needsTranslation: local.needsTranslation,
      createdAt: row.created_at,
      ideaId,
      ideaTitle: local.texts[title] ?? title,
    },
  };
}

/** Kaynak adresinin kısa gösterimi (alan adı); web'deki hostOf ile aynı */
export function hostOf(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

const TR_LETTERS: Record<string, string> = { ç: "c", ğ: "g", ı: "i", ö: "o", ş: "s", ü: "u" };

/** İndirilen PDF'in adı: fikir başlığından sade bir ad + rapor id'sinin başı + dil */
export function pdfFileName(title: string, reportId: string, locale: string): string {
  const slug = title
    .toLocaleLowerCase(locale === "tr" ? "tr" : "en")
    .replace(/[çğıöşü]/g, (ch) => TR_LETTERS[ch] ?? ch)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48)
    .replace(/-+$/, "");
  return `${slug || "report"}-${reportId.slice(0, 8)}-${locale}.pdf`;
}
