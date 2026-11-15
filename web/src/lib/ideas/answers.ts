import type { DefineAnswer } from "@sra/agents";

// Soru turlarının cevapları tur bazında tutulur.
// - Aynı tur yeniden gönderilirse (ör. hata sonrası tekrar "Devam et") o turun
//   cevapları DEĞİŞTİRİLİR, eklenmez; dizi büyümez.
// - Sunucu durum tutmadığı için 2. turda 1. turun cevapları da gönderilir
//   (yoksa model 1. turda cevaplanan alanları yine eksik sanır).
// - Aynı alan için birden fazla cevap varsa en son tur geçerlidir.

export type AnswersByRound = Record<number, DefineAnswer[]>;

/** round turunun cevaplarını yazar; o turdan sonraki turları siler. */
export function setRoundAnswers(byRound: AnswersByRound, round: number, answers: DefineAnswer[]): AnswersByRound {
  const next: AnswersByRound = {};
  for (const [key, value] of Object.entries(byRound)) {
    if (Number(key) < round) next[Number(key)] = value;
  }
  next[round] = answers;
  return next;
}

/** Gönderilecek cevaplar: tur sırasıyla, alan başına tek cevap (son tur kazanır). */
export function flattenAnswers(byRound: AnswersByRound): DefineAnswer[] {
  const byField = new Map<string, DefineAnswer>();
  const rounds = Object.keys(byRound)
    .map(Number)
    .sort((a, b) => a - b);
  for (const round of rounds) {
    for (const answer of byRound[round]) {
      byField.delete(answer.field); // sıra son cevaba göre olsun
      byField.set(answer.field, answer);
    }
  }
  return [...byField.values()];
}
