import {
  BatchCriteriaSetSchema,
  CUSTOM_CRITERION_KEYS,
  DEFAULT_IMPORTANCE,
  MAX_CRITERIA,
  MAX_CUSTOM_CRITERIA,
  type BatchCriteriaSet,
} from "@sra/agents/batch-criteria";
import { SCORE_CRITERIA } from "@sra/agents/score";
import type { Criterion } from "@sra/shared";

// Grup oluşturma formundaki kriter seçimi (saf; test edilir, tarayıcıda çalışır).
// Formun taslağı -> grubun kriter seti. Asıl doğrulama sunucuda aynı şemayla
// (BatchCriteriaSetSchema) yapılır; burada kullanıcıya erken hata gösterilir.

export type CustomDraft = { id: string; name: string; description: string; importance: number };

export type CriteriaDraft = {
  presets: Record<Criterion, { enabled: boolean; importance: number }>;
  custom: CustomDraft[];
};

/** Varsayılan: 6 hazır kriter seçili, hepsi "Orta"; özel kriter yok */
export function initialCriteriaDraft(): CriteriaDraft {
  return {
    presets: Object.fromEntries(SCORE_CRITERIA.map((key) => [key, { enabled: true, importance: DEFAULT_IMPORTANCE }])) as CriteriaDraft["presets"],
    custom: [],
  };
}

export const selectedCount = (draft: CriteriaDraft) =>
  SCORE_CRITERIA.filter((key) => draft.presets[key].enabled).length + draft.custom.length;

/** Bir özel kriter daha eklenebilir mi (en fazla 4 özel, toplamda en fazla 10) */
export const canAddCustom = (draft: CriteriaDraft) =>
  draft.custom.length < MAX_CUSTOM_CRITERIA && selectedCount(draft) < MAX_CRITERIA;

/** Hazır kriter açılabilir mi (toplam 10'u aşmasın) */
export const canEnablePreset = (draft: CriteriaDraft, key: Criterion) =>
  draft.presets[key].enabled || selectedCount(draft) < MAX_CRITERIA;

/** Taslaktan ham set (anahtarlar koddan: özel kriterler sırayla custom_1..4) */
export function draftToRawSet(draft: CriteriaDraft): unknown[] {
  return [
    ...SCORE_CRITERIA.filter((key) => draft.presets[key].enabled).map((key) => ({ key, importance: draft.presets[key].importance })),
    ...draft.custom.map((c, i) => ({
      key: CUSTOM_CRITERION_KEYS[i] ?? `custom_${i + 1}`,
      name: c.name,
      description: c.description,
      importance: c.importance,
    })),
  ];
}

export type DraftError = "none" | "tooMany" | "duplicate" | "text";
export type DraftCheck = { ok: true; set: BatchCriteriaSet } | { ok: false; error: DraftError };

/** Taslağı sunucunun şemasıyla doğrular; hata türünü kullanıcı mesajına çevirmek için döner. */
export function checkCriteriaDraft(draft: CriteriaDraft): DraftCheck {
  const count = selectedCount(draft);
  if (count === 0) return { ok: false, error: "none" };
  if (count > MAX_CRITERIA || draft.custom.length > MAX_CUSTOM_CRITERIA) return { ok: false, error: "tooMany" };
  const parsed = BatchCriteriaSetSchema.safeParse(draftToRawSet(draft));
  if (parsed.success) return { ok: true, set: parsed.data };
  if (parsed.error.issues.some((issue) => issue.message === "duplicate_name")) return { ok: false, error: "duplicate" };
  return { ok: false, error: "text" };
}
