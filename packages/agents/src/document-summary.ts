import type { IdeaStage, ReportLanguage } from "@sra/shared";

// Belge özetinin tipi ve özetten tanım adımının metnine çeviri. Model kodu
// içermez: web istemcisi "@sra/agents/document-summary" ile tarayıcıda da
// kullanır (ana giriş noktası model sağlayıcılarını da yükler).

/** Bir özet alanının üst sınırı (kod uygular; model uzun yazarsa kısaltılır). */
export const MAX_SUMMARY_FIELD_CHARS = 600;

/** Tanım adımının metin sınırı (web/src/lib/ideas/define-input.ts ile aynı). */
export const MAX_IDEA_TEXT_CHARS = 4000;

export const DOCUMENT_SUMMARY_FIELDS = [
  "title",
  "problem",
  "target_customer",
  "solution",
  "revenue_model",
  "team",
] as const;
export type DocumentSummaryField = (typeof DOCUMENT_SUMMARY_FIELDS)[number];

/** Kullanıcıya gösterilen, düzenlenebilir özet. Bilinmeyen alan: null. */
export type DocumentSummary = Record<DocumentSummaryField, string | null> & { stage: IdeaStage | null };

const LABELS: Record<ReportLanguage, Record<DocumentSummaryField | "stage", string>> = {
  tr: {
    title: "Girişimin adı",
    problem: "Problem",
    target_customer: "Hedef müşteri",
    solution: "Çözüm",
    revenue_model: "Gelir modeli",
    team: "Ekip",
    stage: "Aşama",
  },
  en: {
    title: "Startup name",
    problem: "Problem",
    target_customer: "Target customer",
    solution: "Solution",
    revenue_model: "Revenue model",
    team: "Team",
    stage: "Stage",
  },
  es: {
    title: "Nombre de la startup",
    problem: "Problema",
    target_customer: "Cliente objetivo",
    solution: "Solución",
    revenue_model: "Modelo de ingresos",
    team: "Equipo",
    stage: "Etapa",
  },
  ru: {
    title: "Название стартапа",
    problem: "Проблема",
    target_customer: "Целевой клиент",
    solution: "Решение",
    revenue_model: "Модель дохода",
    team: "Команда",
    stage: "Стадия",
  },
};

/**
 * Kullanıcının onayladığı (düzenlemiş olabileceği) özeti tanım adımının
 * serbest metnine çevirir: "Problem: ..." satırları. Boş alanlar yazılmaz;
 * tanım adımı eksikleri soru olarak sorar. En fazla MAX_IDEA_TEXT_CHARS.
 */
export function summaryToIdeaText(summary: Partial<DocumentSummary>, locale: ReportLanguage): string {
  const labels = LABELS[locale];
  const lines: string[] = [];
  for (const field of [...DOCUMENT_SUMMARY_FIELDS, "stage"] as const) {
    const value = summary[field]?.replace(/\s+/g, " ").trim();
    if (value) lines.push(`${labels[field]}: ${value}`);
  }
  const text = lines.join("\n");
  return text.length > MAX_IDEA_TEXT_CHARS ? text.slice(0, MAX_IDEA_TEXT_CHARS).trimEnd() : text;
}
