import type { Criterion, Scoring } from "@sra/shared";

// Fizibilite puanı (CLAUDE.md kural 3): kriter puanları 1-5 (bir kısmını model
// önerir, bir kısmını kod hesaplar: rubric.ts), toplamı bu deterministik kod hesaplar.
//
//   Puan = Σ ağırlık × (s − 1) / 4 × 100   (yuvarlanır, 0-100)
//   Bant: 0-49 zayıf, 50-69 orta, 70-100 iyi
//
// Ağırlıklar sürümlüdür (docs/scoring.md). Yeni raporlar SCORE_WEIGHTS (sürüm 2)
// ile hesaplanır ve sürümü + ağırlıkları kaydeder (content.scoring,
// score_breakdown). Sürümsüz eski raporlar LEGACY_SCORE_WEIGHTS ile gösterilir
// (reportWeights): yeniden hesaplanmaz, kendi ağırlıklarıyla kalır.
//
// Tarayıcı da bu dosyayı kullanır (@sra/agents/score): sadece tip içe aktarır.

export const SCORING_VERSION = 2;

/** Sürüm 2 ağırlıkları (yeni raporlar) */
export const SCORE_WEIGHTS = {
  market: 0.2,
  competition: 0.15,
  differentiation: 0.15,
  patent_risk: 0.15,
  funding: 0.1,
  feasibility: 0.25,
} as const satisfies Record<Criterion, number>;

/** Sürüm 1 ağırlıkları: sürümsüz eski raporlar ve kriter seti olmayan eski toplu gruplar */
export const LEGACY_SCORE_WEIGHTS = {
  market: 0.2,
  competition: 0.2,
  differentiation: 0.15,
  patent_risk: 0.15,
  funding: 0.1,
  feasibility: 0.2,
} as const satisfies Record<Criterion, number>;

export type ScoreWeights = Readonly<Record<Criterion, number>>;

export const SCORE_CRITERIA = Object.keys(SCORE_WEIGHTS) as Criterion[];

/** Yeni rapora yazılan puanlama kaydı */
export function currentScoring(): Scoring {
  return { version: SCORING_VERSION, weights: { ...SCORE_WEIGHTS } };
}

/** Raporun ağırlıkları: kayıtlıysa onlar, sürümsüz eski raporda sürüm 1 */
export function reportWeights(report: { scoring?: Scoring | null } | null | undefined): ScoreWeights {
  return report?.scoring?.weights ?? LEGACY_SCORE_WEIGHTS;
}
export const SCORE_MAX = 100;
const GOOD_FROM = 70;
const MEDIUM_FROM = 50;

export type ScoreBand = "weak" | "medium" | "good";

export function scoreBand(score: number): ScoreBand {
  if (score >= GOOD_FROM) return "good";
  if (score >= MEDIUM_FROM) return "medium";
  return "weak";
}

export type ScoreItem = {
  criterion: Criterion;
  value: number;
  weight: number;
  /** Bu kriterin toplama katkısı (0-100 ölçeğinde, yuvarlanmamış) */
  points: number;
};

export type ScoreResult = { score: number; band: ScoreBand; items: ScoreItem[]; weights: ScoreWeights };

/**
 * 6 kriterin puanından toplam puanı hesaplar. Her kriter tam bir kez ve
 * 1-5 arası tam sayı olmalı; değilse hata fırlatır (eksik puanla toplam verilmez).
 * weights: varsayılan sürüm 2; kayıtlı raporu göstermek için reportWeights(report).
 */
export function computeScore(
  scores: readonly { criterion: Criterion; value: number }[],
  weights: ScoreWeights = SCORE_WEIGHTS,
): ScoreResult {
  const byCriterion = new Map<Criterion, number>();
  for (const { criterion, value } of scores) {
    if (!(criterion in weights)) throw new Error(`Bilinmeyen kriter: ${criterion}`);
    if (byCriterion.has(criterion)) throw new Error(`Tekrarlanan kriter: ${criterion}`);
    if (!Number.isInteger(value) || value < 1 || value > 5) throw new Error(`Geçersiz puan (${criterion}): ${value}`);
    byCriterion.set(criterion, value);
  }
  const items = SCORE_CRITERIA.map((criterion) => {
    const value = byCriterion.get(criterion);
    if (value === undefined) throw new Error(`Eksik kriter: ${criterion}`);
    const weight = weights[criterion];
    return { criterion, value, weight, points: ((weight * (value - 1)) / 4) * SCORE_MAX };
  });
  const score = Math.round(items.reduce((sum, item) => sum + item.points, 0));
  return { score, band: scoreBand(score), items, weights };
}
