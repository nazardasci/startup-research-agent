import type { Criterion } from "@sra/shared";

// Fizibilite puanı (CLAUDE.md kural 3): LLM kriter başına 1-5 önerir, toplamı
// bu deterministik kod hesaplar.
//
//   Puan = Σ ağırlık × (s − 1) / 4 × 100   (yuvarlanır, 0-100)
//   Bant: 0-49 zayıf, 50-69 orta, 70-100 iyi
//
// Tarayıcı da bu dosyayı kullanır (@sra/agents/score): sadece tip içe aktarır.

export const SCORE_WEIGHTS = {
  market: 0.2,
  competition: 0.2,
  differentiation: 0.15,
  patent_risk: 0.15,
  funding: 0.1,
  feasibility: 0.2,
} as const satisfies Record<Criterion, number>;

export const SCORE_CRITERIA = Object.keys(SCORE_WEIGHTS) as Criterion[];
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

export type ScoreResult = { score: number; band: ScoreBand; items: ScoreItem[] };

/**
 * 6 kriterin puanından toplam puanı hesaplar. Her kriter tam bir kez ve
 * 1-5 arası tam sayı olmalı; değilse hata fırlatır (eksik puanla toplam verilmez).
 */
export function computeScore(scores: readonly { criterion: Criterion; value: number }[]): ScoreResult {
  const byCriterion = new Map<Criterion, number>();
  for (const { criterion, value } of scores) {
    if (!(criterion in SCORE_WEIGHTS)) throw new Error(`Bilinmeyen kriter: ${criterion}`);
    if (byCriterion.has(criterion)) throw new Error(`Tekrarlanan kriter: ${criterion}`);
    if (!Number.isInteger(value) || value < 1 || value > 5) throw new Error(`Geçersiz puan (${criterion}): ${value}`);
    byCriterion.set(criterion, value);
  }
  const items = SCORE_CRITERIA.map((criterion) => {
    const value = byCriterion.get(criterion);
    if (value === undefined) throw new Error(`Eksik kriter: ${criterion}`);
    const weight = SCORE_WEIGHTS[criterion];
    return { criterion, value, weight, points: ((weight * (value - 1)) / 4) * SCORE_MAX };
  });
  const score = Math.round(items.reduce((sum, item) => sum + item.points, 0));
  return { score, band: scoreBand(score), items };
}
