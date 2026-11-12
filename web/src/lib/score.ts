// Fizibilite puanının (0-100) renk bandı. Deterministik kod (CLAUDE.md kural 3).
// Eşikler ilk öneri; puan hesaplama kodu yazılınca birlikte gözden geçirilmeli.

export type ScoreBand = "good" | "medium" | "weak";

export const SCORE_MAX = 100;
const GOOD_FROM = 70;
const MEDIUM_FROM = 40;

export function getScoreBand(score: number): ScoreBand {
  if (score >= GOOD_FROM) return "good";
  if (score >= MEDIUM_FROM) return "medium";
  return "weak";
}

/** Puanı 0-100 arasına sıkıştırır ve tam sayıya yuvarlar (gösterim için). */
export function clampScore(score: number): number {
  if (!Number.isFinite(score)) return 0;
  return Math.round(Math.min(SCORE_MAX, Math.max(0, score)));
}
