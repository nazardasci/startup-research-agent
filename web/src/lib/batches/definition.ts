import { NOT_STATED, type DocumentSummary, type PrescreenDefinitionFields } from "@sra/agents";
import { IdeaDefinitionSchema, type IdeaDefinition, type ReportLanguage } from "@sra/shared";

// Toplu modda soru-cevap (tanım adımı) yok: tarama tanımı (IdeaDefinition)
// doğrudan belge özetinden (summarizeDocument) ve ön elemenin çıkardığı ek
// alanlardan kurulur. Belgede olmayan metin alanı "Belgede belirtilmemiş"
// olur (uydurulmaz, CLAUDE.md kural 5). Saf modül; test edilir.

const MAX_TEXT = 2000;

export type BatchDefinition = {
  definition: IdeaDefinition;
  /** Belgede bulunmayan alanlar (arayüz ve kayıt için) */
  missing: (keyof IdeaDefinition)[];
};

const clean = (value: string | null | undefined) => {
  const text = value?.replace(/\s+/g, " ").trim();
  return text ? text.slice(0, MAX_TEXT) : null;
};

/** Başlıktan anahtar kelime çıkarır (anahtar kelime de yoksa son çare: başlığın kendisi). */
const titleKeywords = (title: string) => [title.slice(0, 60)];

export function buildBatchDefinition(
  summary: DocumentSummary,
  extra: PrescreenDefinitionFields,
  locale: ReportLanguage,
  fallbackTitle: string,
): BatchDefinition {
  const notStated = NOT_STATED[locale];
  const missing: (keyof IdeaDefinition)[] = [];
  const field = (key: keyof IdeaDefinition, value: string | null | undefined) => {
    const text = clean(value);
    if (text) return text;
    missing.push(key);
    return notStated;
  };

  const title = clean(summary.title)?.slice(0, 200) ?? (missing.push("title"), fallbackTitle.slice(0, 200));
  const keywordsTr = extra.keywords_tr.length ? extra.keywords_tr : (missing.push("keywords_tr"), titleKeywords(title));
  const keywordsEn = extra.keywords_en.length ? extra.keywords_en : (missing.push("keywords_en"), titleKeywords(title));
  // Aşama bir seçenek listesi; belgede yoksa en erken aşama ("fikir") varsayılır ve eksik olarak işaretlenir
  const stage = summary.stage ?? (missing.push("stage"), "idea" as const);

  const definition: IdeaDefinition = {
    title,
    problem: field("problem", summary.problem),
    target_customer: field("target_customer", summary.target_customer),
    solution: field("solution", summary.solution),
    value_proposition: field("value_proposition", extra.value_proposition),
    sector: field("sector", extra.sector),
    geography: field("geography", extra.geography),
    revenue_model: field("revenue_model", summary.revenue_model),
    stage,
    keywords_tr: keywordsTr,
    keywords_en: keywordsEn,
    team_resources: field("team_resources", summary.team),
  };
  // Şema her zaman sağlanır (boş alan kalmaz); yine de doğrula
  return { definition: IdeaDefinitionSchema.parse(definition), missing };
}
