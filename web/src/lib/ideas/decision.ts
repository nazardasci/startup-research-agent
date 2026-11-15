// Ön rapor kararının ortak sabitleri (sunucu ve tarayıcı).

/** "İyileştir" en fazla kaç kez kullanılabilir (ideas.improve_rounds) */
export const MAX_IMPROVE_ROUNDS = 2;

export type DecisionChoice = "reject" | "improve" | "accept";

/** Kalan iyileştirme turu (0..MAX) */
export function improveRoundsLeft(used: number): number {
  return Math.max(0, MAX_IMPROVE_ROUNDS - Math.max(0, used));
}
