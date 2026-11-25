import { IdeaDefinitionSchema, type IdeaDefinition } from "@sra/shared";

// Tanım kartının alanları ve form <-> tanım dönüşümü (saf; test edilir).
// Kurallar web'deki DefinitionCard ile aynı: zorunlu alanlar boş olamaz,
// isteğe bağlı alanlar boşsa gönderilmez, anahtar kelimeler virgülle,
// varsayımlar satır satır.

export type TextField = Exclude<keyof IdeaDefinition, "stage" | "keywords_tr" | "keywords_en" | "assumptions">;

export const DEFINITION_FIELDS: { field: TextField; long?: boolean; optional?: boolean; max: number }[] = [
  { field: "title", max: 200 },
  { field: "problem", long: true, max: 2000 },
  { field: "target_customer", long: true, max: 2000 },
  { field: "solution", long: true, max: 2000 },
  { field: "value_proposition", long: true, max: 2000 },
  { field: "revenue_model", long: true, max: 2000 },
  { field: "sector", max: 300 },
  { field: "geography", max: 300 },
  { field: "technology", optional: true, max: 300 },
  { field: "team_resources", optional: true, max: 300 },
];

const splitList = (value: string, separator: RegExp) =>
  value
    .split(separator)
    .map((s) => s.trim())
    .filter(Boolean);

export type FormValues = Record<TextField | "stage" | "keywords_tr" | "keywords_en" | "assumptions", string>;

/** Formdaki metinlerden tanım (saf; web'deki kartla aynı kurallar) */
export function definitionFromForm(values: FormValues) {
  const candidate = {
    ...Object.fromEntries(
      DEFINITION_FIELDS.map(({ field }) => [field, values[field].trim()] as const).filter(
        ([field, value]) => value || !DEFINITION_FIELDS.find((f) => f.field === field)?.optional,
      ),
    ),
    stage: values.stage,
    keywords_tr: splitList(values.keywords_tr, /,/),
    keywords_en: splitList(values.keywords_en, /,/),
    ...(values.assumptions.trim() ? { assumptions: splitList(values.assumptions, /\n/) } : {}),
  };
  return IdeaDefinitionSchema.safeParse(candidate);
}

/** Tanımdan formun başlangıç değerleri */
export function formValues(definition: IdeaDefinition): FormValues {
  return {
    ...(Object.fromEntries(DEFINITION_FIELDS.map(({ field }) => [field, definition[field] ?? ""])) as Record<TextField, string>),
    stage: definition.stage,
    keywords_tr: definition.keywords_tr.join(", "),
    keywords_en: definition.keywords_en.join(", "),
    assumptions: (definition.assumptions ?? []).join("\n"),
  };
}
