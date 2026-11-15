// Kaynağa dayanma kontrolleri (CLAUDE.md kural 2 ve 5).
// Model bir sayı, fiyat ya da tarih yazdıysa, o değer gösterdiği kaynağın
// metninde gerçekten geçmeli. Geçmiyorsa uydurma sayılır ve kod onu atar.
// Kontroller bilerek basit ve katıdır: şüpheli değeri tutmaktansa atmak daha iyi.

const SCALES: [RegExp, number][] = [
  [/^(trilyon|trillion|tn)\b/i, 1e12],
  [/^(milyar|billion|bn)\b/i, 1e9],
  [/^(milyon|million|mn|mio)\b/i, 1e6],
  [/^(bin|thousand|k)\b/i, 1e3],
];

const NUMBER_TOKEN = /\d+(?:[.,]\d+)*/g;

/** "1.200,5" gibi bir yazımın olası değerleri (nokta/virgül hem ondalık hem binlik olabilir). */
function interpretations(token: string): number[] {
  const dotDecimal = Number(token.replace(/,/g, ""));
  const commaDecimal = Number(token.replace(/\./g, "").replace(",", "."));
  return [...new Set([dotDecimal, commaDecimal].filter(Number.isFinite))];
}

type NumberMention = { token: string; values: number[]; scaled: boolean };

/** Metindeki sayılar; arkasından "milyon", "billion" gibi bir çarpan geliyorsa o hali de. */
export function extractNumbers(text: string): NumberMention[] {
  const mentions: NumberMention[] = [];
  for (const match of text.matchAll(NUMBER_TOKEN)) {
    const token = match[0];
    const base = interpretations(token);
    const after = text.slice((match.index ?? 0) + token.length).trimStart();
    const scale = SCALES.find(([pattern]) => pattern.test(after))?.[1];
    const values = scale ? [...base, ...base.map((v) => v * scale)] : base;
    mentions.push({ token, values, scaled: Boolean(scale) });
  }
  return mentions;
}

const same = (a: number, b: number) => Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));

/** value, metindeki sayılardan biri mi? */
export function numberInText(value: number, text: string): boolean {
  return extractNumbers(text).some((m) => m.values.some((v) => same(v, value)));
}

/**
 * Bir iddia metnindeki her sayı kaynak metninde de geçiyor mu?
 * Çarpansız tek basamaklı sayılar (ör. "3 rakip") sayılmaz.
 */
export function claimNumbersInText(claim: string, text: string): boolean {
  const known = extractNumbers(text).flatMap((m) => m.values);
  return extractNumbers(claim)
    .filter((m) => m.scaled || !/^\d$/.test(m.token))
    .every((m) => m.values.some((v) => known.some((k) => same(k, v))));
}

/** Karşılaştırma için: küçük harf (Türkçe), noktalama ve fazla boşluk yok. */
export function normalizeText(text: string): string {
  return text
    .toLocaleLowerCase("tr")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** needle, haystack içinde (normalize edilmiş halde) geçiyor mu? */
export function textInText(needle: string, haystack: string): boolean {
  const n = normalizeText(needle);
  return n.length > 0 && normalizeText(haystack).includes(n);
}

const MONTHS: Record<string, number> = {
  ocak: 1, şubat: 2, subat: 2, mart: 3, nisan: 4, mayıs: 5, mayis: 5, haziran: 6,
  temmuz: 7, ağustos: 8, agustos: 8, eylül: 9, eylul: 9, ekim: 10, kasım: 11, kasim: 11, aralık: 12, aralik: 12,
  january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8,
  september: 9, october: 10, november: 11, december: 12,
};

function utcDate(year: number, month: number, day: number): Date | null {
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCMonth() === month - 1 && date.getUTCDate() === day ? date : null;
}

/** "2026-12-31", "31.12.2026", "31/12/2026", "31 Aralık 2026", "December 31, 2026" -> tarih. */
export function parseDeadline(text: string): Date | null {
  const t = text.trim().toLocaleLowerCase("tr");
  let m = t.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return utcDate(+m[1], +m[2], +m[3]);
  m = t.match(/(\d{1,2})[./](\d{1,2})[./](\d{4})/);
  if (m) return utcDate(+m[3], +m[2], +m[1]);
  m = t.match(/(\d{1,2})\s+(\p{L}+)\s+(\d{4})/u);
  if (m && MONTHS[m[2]]) return utcDate(+m[3], MONTHS[m[2]], +m[1]);
  m = t.match(/(\p{L}+)\s+(\d{1,2}),?\s+(\d{4})/u);
  if (m && MONTHS[m[1]]) return utcDate(+m[3], MONTHS[m[1]], +m[2]);
  return null;
}
