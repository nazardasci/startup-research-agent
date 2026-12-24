// Fizibilite puanının bandı ve ağırlıkları: tek kaynak packages/agents/src/score.ts
// (CLAUDE.md kural 3: puanı kod hesaplar). Bantlar: 0-49 zayıf, 50-69 orta, 70-100 iyi.
export { reportWeights, SCORE_MAX, SCORE_WEIGHTS, scoreBand as getScoreBand, type ScoreBand } from "@sra/agents/score";
import { SCORE_MAX } from "@sra/agents/score";

/** Puanı 0-100 arasına sıkıştırır ve tam sayıya yuvarlar (gösterim için). */
export function clampScore(score: number): number {
  if (!Number.isFinite(score)) return 0;
  return Math.round(Math.min(SCORE_MAX, Math.max(0, score)));
}
