// PDF şablonunun saf yardımcıları (React ve dosya erişimi yok; test edilebilir).

/**
 * Gömülü Noto Sans'ta olmayan karakterler: ok ve yaklaşık işareti yazıya
 * çevrilir, emoji atılır (kaynak başlıklarında görülüyor; yoksa boş kutu çıkar).
 */
export function pdfText(text: string): string {
  return text
    .replace(/→/g, "->")
    .replace(/≈/g, "~")
    .replace(/(?![©®™])\p{Extended_Pictographic}/gu, "")
    .replace(/[️‍]/g, "")
    .replace(/ {2,}/g, " ")
    .trim();
}

/** Kaynakça için kısa adres: protokol ve www yok, uzunsa ortadan değil sondan kırpılır */
export function shortUrl(url: string, max = 72): string {
  const bare = url.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "");
  return bare.length > max ? `${bare.slice(0, max - 1)}…` : bare;
}

/** Puan halkasının SVG yayı (saat 12'den başlar, saat yönünde); 0 puanda boş */
export function ringArc(score: number, center: number, radius: number): string {
  const value = Math.min(99.99, Math.max(0, score));
  if (value === 0) return "";
  const angle = (2 * Math.PI * value) / 100;
  const x = center + radius * Math.sin(angle);
  const y = center - radius * Math.cos(angle);
  const round = (n: number) => Math.round(n * 1000) / 1000;
  return `M ${center} ${center - radius} A ${radius} ${radius} 0 ${value > 50 ? 1 : 0} 1 ${round(x)} ${round(y)}`;
}

export type SectionPages = Record<string, number>;

/** İki geçişte ölçülen bölüm sayfaları aynı mı? (içindekiler numaraları oturdu mu) */
export function samePages(a: SectionPages, b: SectionPages): boolean {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}
