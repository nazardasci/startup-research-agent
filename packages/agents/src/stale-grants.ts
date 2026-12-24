import type { ReportLanguage, TableRow } from "@sra/shared";

// Eski / süresi dolmuş hibe programları (docs/scoring.md "Fon"). Kod belirler, modele bırakılmaz.
//
// Program "muhtemelen süresi dolmuş" (stale: true) sayılır, son başvuru tarihi doğrulanmamışsa
// (deadline_verified false) VE şunlardan biri varsa:
//   - Duyurunun yılı şimdiki yıldan 2'den fazla eski. Yıl şuralardan okunur:
//       NIH duyuru numarası: PA-12-196, PAR-25-123, RFA-AI-19-001, NOT-OD-18-001 (iki haneli yıl)
//       NSF duyuru numarası: NSF 19-560 (iki haneli yıl)
//       Program adında ya da kaynak başlığında dört haneli yıl: "2019 Yılı Çağrısı", "FY2019"
//     Birden fazla yıl varsa en yenisi alınır ("2019-2026" -> 2026). Kaynak özetindeki serbest
//     yıllar ("2005'te kuruldu") sayılmaz; duyuru numaraları özette de aranır.
//   - Kaynak metni duyurunun süresinin dolduğunu / arşivlendiğini / kapandığını söylüyor.
// Stale program fon puanı sayımına girmez; raporda tablodan çıkar ve ayrı kısa satırda
// "eski duyuru, güncelliği doğrulanmadı" diye gösterilir. TR ve US için aynı kural.

/** Bu kadar yıldan eski duyurular stale (yıl < şimdiki yıl − 2) */
export const STALE_AFTER_YEARS = 2;

const NIH_NOTICE = /\b(?:PA|PAR|PAS|RFA|NOT|OTA)-(?:[A-Z]{2}-)?(\d{2})-\d{3}\b/g;
const NSF_NOTICE = /\bNSF[\s-]*(\d{2})-\d{3}\b/gi;
const FULL_YEAR = /(?<!\d)((?:19|20)\d{2})(?!\d)/g;

const EXPIRED_PATTERNS = [
  /\bexpired\b/i,
  /\barchived?\b/i,
  /\b(?:is|was|now|has been|have been|applications?|solicitation|competition|program|funding opportunity|status:?)\s+closed\b/i,
  /\bno longer (?:accepting|available|active)\b/i,
  /süresi (?:dol|bit)/iu,
  /sona er(?:di|miştir)/iu,
  /başvurular(?:ı)? kapan/iu,
  /çağrı(?:sı)? kapan/iu,
  /\barşiv/iu,
];

function years(pattern: RegExp, text: string, twoDigit: boolean): number[] {
  return [...text.matchAll(pattern)].map((m) => (twoDigit ? 2000 + Number(m[1]) : Number(m[1])));
}

/** Duyurunun yılı (en yenisi); bulunamazsa null */
export function grantYear(input: { program?: string | null; url?: string | null; title?: string | null; snippet?: string | null }): number | null {
  const named = [input.program, input.title].filter(Boolean).join(" \n ");
  const all = [named, input.url, input.snippet].filter(Boolean).join(" \n ");
  const found = [
    ...years(NIH_NOTICE, all, true),
    ...years(NSF_NOTICE, all, true),
    ...years(FULL_YEAR, named, false),
  ];
  return found.length ? Math.max(...found) : null;
}

export function saysExpired(text: string): boolean {
  return EXPIRED_PATTERNS.some((p) => p.test(text));
}

export type StaleInput = {
  program?: string | null;
  url?: string | null;
  title?: string | null;
  snippet?: string | null;
  deadline_verified?: boolean;
};

/** Program muhtemelen süresi dolmuş mu (son başvuru tarihi doğrulanmışsa asla) */
export function isStaleGrant(input: StaleInput, now: Date): boolean {
  if (input.deadline_verified === true) return false;
  const year = grantYear(input);
  if (year !== null && year < now.getUTCFullYear() - STALE_AFTER_YEARS) return true;
  return saysExpired([input.title, input.snippet].filter(Boolean).join(" \n "));
}

export const isStaleRow = (row: TableRow) => row.stale === true;

/** Raporda stale programların ayrı satırı: "Eski duyuru, güncelliği doğrulanmadı: X, Y" */
export const STALE_GRANTS_LABEL: Record<ReportLanguage, string> = {
  tr: "Eski duyuru, güncelliği doğrulanmadı",
  en: "Old announcement, not verified as current",
  es: "Convocatoria antigua, vigencia no verificada",
  ru: "Старое объявление, актуальность не подтверждена",
};

/** Fon gerekçesine eklenen not (stale programlar sayılmadı) */
export const STALE_FUNDING_NOTE: Record<ReportLanguage, (n: number) => string> = {
  tr: (n) => ` ${n} eski duyuru (güncelliği doğrulanmadı) sayılmadı.`,
  en: (n) => ` ${n} old announcement(s) (not verified as current) were not counted.`,
  es: (n) => ` No se contaron ${n} convocatoria(s) antigua(s) (vigencia no verificada).`,
  ru: (n) => ` Не учтено старых объявлений (актуальность не подтверждена): ${n}.`,
};

/** Ana ajan prompt'larına eklenen kural */
export const STALE_PROMPT_RULE =
  '- Grants: a table row with stale: true is an old announcement that is probably closed. Never present it as available or count it as a funding option; if you mention it, say it is an old announcement whose currency was not verified.';
