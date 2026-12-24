import { z } from "zod";
import { CriterionSchema, type Criterion } from "@sra/shared";
import { computeScore, LEGACY_SCORE_WEIGHTS, SCORE_CRITERIA, SCORE_MAX, scoreBand, type ScoreBand } from "./score.ts";

// Toplu değerlendirme: grubun KRİTER SETİ ve ön eleme puanının hesabı (saf; test
// edilir; tarayıcı da kullanır: "@sra/agents/batch-criteria", model kodu içermez).
//
// - Kurum, grubu açarken 6 hazır kriterden istediklerini ve en fazla 4 özel kriter
//   seçer; her kriterin önemi 1-5. Set evaluation_batches.criteria'da (jsonb) durur
//   ve grup açıldıktan sonra DEĞİŞMEZ (veritabanında trigger).
// - Toplam puanı model değil KOD hesaplar (CLAUDE.md kural 3):
//     toplam = Σ(önem × (puan − 1)) / Σ(önem × 4) × 100   (yuvarlanır, 0-100)
//   Ölçek eski formülle aynı: her kriter 1 → 0, 3 → 50, 5 → 100. Bant eşikleri
//   de aynı (scoreBand: 70+ iyi, 50-69 orta, 0-49 zayıf).
// - Set null = kriter seçimi öncesi açılmış ESKİ grup: 6 hazır kriter, mevcut
//   ağırlıklı formül, SÜRÜM 1 ağırlıklarıyla (LEGACY_SCORE_WEIGHTS; rapor ağırlıkları
//   sürüm 2'de değişti, docs/scoring.md). Böylece eski grupların puanları değişmez ve
//   eski gruba sonradan eklenen belgeler de aynı ölçekte puanlanır.
// - Özel kriter adı ve açıklaması KULLANICI METNİDİR: burada uzunluk ve karakter
//   sınırıyla doğrulanır; modele talimat olarak değil, ayrı bir veri bloğu olarak
//   verilir (prescreen.ts).

export const MIN_CRITERIA = 1;
export const MAX_CRITERIA = 10;
export const MAX_CUSTOM_CRITERIA = 4;
export const MAX_CRITERION_NAME_CHARS = 40;
export const MAX_CRITERION_DESCRIPTION_CHARS = 200;
export const MIN_IMPORTANCE = 1;
export const MAX_IMPORTANCE = 5;
/** Varsayılan önem: "Orta" */
export const DEFAULT_IMPORTANCE = 3;
export const IMPORTANCE_LEVELS = [1, 2, 3, 4, 5] as const;

export const CUSTOM_CRITERION_KEYS = ["custom_1", "custom_2", "custom_3", "custom_4"] as const;
export type CustomCriterionKey = (typeof CUSTOM_CRITERION_KEYS)[number];
export type CriterionKey = Criterion | CustomCriterionKey;

export const isCustomKey = (key: string): key is CustomCriterionKey => (CUSTOM_CRITERION_KEYS as readonly string[]).includes(key);
export const isPresetKey = (key: string): key is Criterion => (SCORE_CRITERIA as readonly string[]).includes(key);

/**
 * Belge bir hazır kriter hakkında hiçbir şey söylemiyorsa verilen SABİT puan.
 *
 *   2: eksikliği başvurunun zayıflığıdır (değerlendirici bunu bekler):
 *      pazar / hedef müşteri, farklılaşma, uygulanabilirlik (ekip, aşama, plan).
 *   3: belgeden bilinemez, iki yöne de kanıt yok (nötr): rekabet yoğunluğu,
 *      patent riski, fon / destek uygunluğu. Bunlar kaynaklı taramada ölçülür.
 *
 * Kalibrasyon: orta kalitede tipik bir başvuru (net müşteri ve ürün, rakip /
 * fikri mülkiyet / fon bilgisi yok) bu kuralla 40-60 bandına düşer; hiçbir
 * şey anlatmayan ya da zayıf içerikli belge, belirtilen kriterlerde düşük
 * puan aldığı için 40'ın altında kalır. (tests/fixtures/batch ile ölçülür:
 * npm run eval:prescreen --workspace=web; 2026-12-10: 3 çalıştırmada 6/6 bantta)
 */
export const NOT_STATED_VALUE: Record<Criterion, number> = {
  market: 2,
  competition: 3,
  differentiation: 2,
  patent_risk: 3,
  funding: 3,
  feasibility: 2,
};
/**
 * Belge bir ÖZEL kriter hakkında hiçbir şey söylemiyorsa: sabit 2. Kurum bu
 * kriteri kendisi seçtiği için başvurunun ona değinmesini bekler; eksiklik zayıflıktır.
 */
export const CUSTOM_NOT_STATED_VALUE = 2;

// ---------- Şema (sunucu doğrulaması; aynı şema tarayıcıda da kullanılır) ----------

/**
 * Özel kriter metni: harf, rakam, boşluk ve sınırlı noktalama. Açılı / küme /
 * köşeli parantez, ters tırnak, ters bölü, $, =, | ve kontrol karakterleri YOK:
 * modele verilen veri bloğunun sınırlarını (<custom_criteria>) kapatamasın,
 * şablon / kod gibi görünmesin. Satır sonları tek boşluğa indirilir.
 */
const SAFE_TEXT = /^[\p{L}\p{M}\p{N} .,;:!?'"()%&/+\-–—_#*]+$/u;

const collapse = (value: string) => value.replace(/\s+/g, " ").trim();

const safeText = (max: number) =>
  z
    .string()
    .max(max * 4) // dönüşümden önce de üst sınır (çok uzun girdi işlenmesin)
    .transform(collapse)
    .pipe(z.string().min(1).max(max).regex(SAFE_TEXT));

export const ImportanceSchema = z.number().int().min(MIN_IMPORTANCE).max(MAX_IMPORTANCE);

export const PresetCriterionSchema = z.strictObject({
  key: CriterionSchema,
  importance: ImportanceSchema,
});

export const CustomCriterionSchema = z.strictObject({
  key: z.enum(CUSTOM_CRITERION_KEYS),
  name: safeText(MAX_CRITERION_NAME_CHARS),
  description: safeText(MAX_CRITERION_DESCRIPTION_CHARS),
  importance: ImportanceSchema,
});

export type PresetCriterion = z.infer<typeof PresetCriterionSchema>;
export type CustomCriterion = z.infer<typeof CustomCriterionSchema>;
export type BatchCriterion = PresetCriterion | CustomCriterion;
/** Grubun kriter seti: önce hazır kriterler (SCORE_CRITERIA sırası), sonra özel kriterler (custom_1..4) */
export type BatchCriteriaSet = BatchCriterion[];

export const isCustomCriterion = (c: BatchCriterion): c is CustomCriterion => isCustomKey(c.key);

const keyOrder = (key: CriterionKey) =>
  isPresetKey(key) ? SCORE_CRITERIA.indexOf(key) : SCORE_CRITERIA.length + CUSTOM_CRITERION_KEYS.indexOf(key);

/**
 * Kriter seti: 1-10 kriter, en fazla 4 özel, anahtar ve (büyük/küçük harf
 * duyarsız) özel ad tekrarsız. Çıktı sıralanmış olur (hazırlar, sonra özeller).
 */
export const BatchCriteriaSetSchema = z
  .array(z.union([PresetCriterionSchema, CustomCriterionSchema]))
  .min(MIN_CRITERIA)
  .max(MAX_CRITERIA)
  .superRefine((items, ctx) => {
    const keys = items.map((c) => c.key);
    if (new Set(keys).size !== keys.length) ctx.addIssue({ code: "custom", message: "duplicate_key" });
    const custom = items.filter(isCustomCriterion);
    if (custom.length > MAX_CUSTOM_CRITERIA) ctx.addIssue({ code: "custom", message: "too_many_custom" });
    const names = custom.map((c) => c.name.toLocaleLowerCase("tr"));
    if (new Set(names).size !== names.length) ctx.addIssue({ code: "custom", message: "duplicate_name" });
  })
  .transform((items) => [...items].sort((a, b) => keyOrder(a.key) - keyOrder(b.key)) as BatchCriteriaSet);

/** Yeni grubun varsayılanı: 6 hazır kriter, hepsi "Orta" önemde */
export const DEFAULT_CRITERIA_SET: BatchCriteriaSet = SCORE_CRITERIA.map((key) => ({ key, importance: DEFAULT_IMPORTANCE }));

/**
 * jsonb'den gelen seti okur. null/undefined: eski grup (null). Geçersizse hata
 * fırlatır: sessizce eski formüle düşüp grubu yanlış ölçekle puanlamasın
 * (veritabanındaki şekil kontrolü bunu zaten engeller).
 */
export function readCriteriaSet(value: unknown): BatchCriteriaSet | null {
  if (value === null || value === undefined) return null;
  const parsed = BatchCriteriaSetSchema.safeParse(value);
  if (!parsed.success) throw new Error("evaluation_batches.criteria geçersiz");
  return parsed.data;
}

/** Puanlanan kriter anahtarları, sırasıyla. null: eski grup, 6 hazır kriter. */
export function criteriaKeys(set: BatchCriteriaSet | null): CriterionKey[] {
  return set ? set.map((c) => c.key) : [...SCORE_CRITERIA];
}

// ---------- Kriter puanı ----------

/** Modelin önerdiği değeri 1-5 tam sayıya çevirir (sayı değilse 1: en temkinli). */
export function toCriterionValue(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(5, Math.max(1, Math.round(value)));
}

/**
 * Kriterin puanı (kod kuralı): belge kriter hakkında bir şey söylemiyorsa modelin
 * önerisi YOK SAYILIR ve sabit puan verilir (hazır: NOT_STATED_VALUE, özel: 2);
 * söylüyorsa model önerisi 1-5 tam sayıya çevrilir.
 */
export function resolveCriterionValue(key: CriterionKey, stated: boolean, modelValue: number): number {
  if (!stated) return isPresetKey(key) ? NOT_STATED_VALUE[key] : CUSTOM_NOT_STATED_VALUE;
  return toCriterionValue(modelValue);
}

// ---------- Toplam puan ----------

export type BatchScoreFormula = "legacy_weights" | "importance_weighted";

export type BatchScoreItem = {
  key: CriterionKey;
  value: number;
  /** 1-5 önem; eski formülde null */
  importance: number | null;
  /** Toplamdaki payı (0-1): eski formülde LEGACY_SCORE_WEIGHTS, yeni formülde önem / Σ önem */
  weight: number;
  /** Bu kriterin toplama katkısı (0-100 ölçeğinde, yuvarlanmamış) */
  points: number;
};

export type BatchScoreResult = { score: number; band: ScoreBand; formula: BatchScoreFormula; items: BatchScoreItem[] };

export type CriterionValueInput = { key: string; value: number };

/**
 * Ön eleme toplamını hesaplar. Setteki her kriter tam bir kez ve 1-5 tam sayı
 * olmalı; sette olmayan, tekrarlanan ya da eksik kriterde hata fırlatır (eksik
 * puanla toplam verilmez).
 *
 *   set null (eski grup): computeScore, sürüm 1 ağırlıkları (Σ ağırlık × (s−1)/4 × 100)
 *   set var:              Σ(önem × (puan − 1)) / Σ(önem × 4) × 100
 */
export function computeBatchScore(set: BatchCriteriaSet | null, values: readonly CriterionValueInput[]): BatchScoreResult {
  if (set === null) {
    for (const { key } of values) if (!isPresetKey(key)) throw new Error(`Bilinmeyen kriter: ${key}`);
    const legacy = computeScore(
      values.map(({ key, value }) => ({ criterion: key as Criterion, value })),
      LEGACY_SCORE_WEIGHTS,
    );
    return {
      score: legacy.score,
      band: legacy.band,
      formula: "legacy_weights",
      items: legacy.items.map((item) => ({ key: item.criterion, value: item.value, importance: null, weight: item.weight, points: item.points })),
    };
  }

  if (set.length < MIN_CRITERIA) throw new Error("Kriter seti boş olamaz");
  const importance = new Map<string, number>(set.map((c) => [c.key, c.importance]));
  const byKey = new Map<string, number>();
  for (const { key, value } of values) {
    if (!importance.has(key)) throw new Error(`Sette olmayan kriter: ${key}`);
    if (byKey.has(key)) throw new Error(`Tekrarlanan kriter: ${key}`);
    if (!Number.isInteger(value) || value < 1 || value > 5) throw new Error(`Geçersiz puan (${key}): ${value}`);
    byKey.set(key, value);
  }
  const totalImportance = set.reduce((sum, c) => sum + c.importance, 0);
  const max = 4 * totalImportance;
  const items = set.map((c): BatchScoreItem => {
    const value = byKey.get(c.key);
    if (value === undefined) throw new Error(`Eksik kriter: ${c.key}`);
    return { key: c.key, value, importance: c.importance, weight: c.importance / totalImportance, points: ((c.importance * (value - 1)) / max) * SCORE_MAX };
  });
  // Tam sayılarla çarpıp en sonda böl: 37,5 gibi sınır değerler kayan noktadan etkilenmesin
  const raw = items.reduce((sum, item) => sum + (item.importance as number) * (item.value - 1), 0);
  const score = Math.round((raw * SCORE_MAX) / max);
  return { score, band: scoreBand(score), formula: "importance_weighted", items };
}
