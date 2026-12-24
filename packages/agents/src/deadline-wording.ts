import type { AgentOutput, ReportLanguage } from "@sra/shared";
import { normalizeText } from "./scan/grounding.ts";

// Hibe ifadeleri (ön rapor ve detaylı rapor): son başvuru tarihi doğrulanmamış
// (deadline_verified false) bir program "açık / başvuruya açık / open" diye
// yazılmaz. Kural önce prompt'ta (DEADLINE_PROMPT_RULE), sonra kodda:
//   - Cümle "açık" ifadesi içeriyorsa ve doğrulanmış bir programı anmıyorsa,
//   - ve hiç doğrulanmış program yoksa ya da cümle doğrulanmamış bir programı anıyorsa,
//   cümle "<program>: son başvuru tarihi doğrulanmadı." ile değiştirilir (kaynakları korunur).
// Puan, grounding ve kaynak kuralları değişmez; değişen cümle sayısı errors'a yazılır.

export const DEADLINE_PROMPT_RULE =
  "- Grants: a program counts as open only if its table row has deadline_verified: true. For every other program never say it is open, accepting applications or similar (in any language); write that its application deadline was not verified.";

export type GrantDeadlines = { verified: string[]; unverified: string[] };

/** Hibe ajanının tablosundan doğrulanmış / doğrulanmamış program adları */
export function grantDeadlines(outputs: readonly AgentOutput[]): GrantDeadlines {
  const result: GrantDeadlines = { verified: [], unverified: [] };
  for (const row of outputs.find((o) => o.agent === "grants")?.table ?? []) {
    const program = typeof row.program === "string" ? row.program.trim() : "";
    if (!program) continue;
    // Yıl boyu açık (rolling, kaynakta doğrulanmış) program da "açık" yazılabilir; eski duyuru (stale) asla
    const open = row.stale !== true && (row.deadline_verified === true || row.rolling === true);
    (open ? result.verified : result.unverified).push(program);
  }
  return result;
}

const L = "(?<!\\p{L})";
const R = "(?!\\p{L})";
const re = (body: string) => new RegExp(`${L}(?:${body})${R}`, "u");

/** Her zaman hibe bağlamında olan ifadeler */
const STRONG = [
  // tr
  re("başvuru(?:lar|ya|lara|ları|su|ları)? (?:şu an(?:da)? |hâlâ |hala |halen )?açık(?:tır|tir)?"),
  re("çağrı(?:sı|ya|lar|ları)? (?:şu an(?:da)? |hâlâ |hala |halen )?açık(?:tır|tir)?"),
  re("açık (?:olan )?(?:çağrı|hibe|destek|program)\\p{L}*"),
  // en
  re("open (?:for|to) applications?"),
  re("accepting applications?"),
  re("applications? (?:are|is) (?:now |currently |still )?open"),
  re("open calls?"),
  re("(?:calls?|programs?|programmes?|grants?|schemes?) (?:is|are) (?:now |currently |still )?open"),
  // es
  re("abiert[oa]s? (?:a|para) (?:solicitudes|postulaciones|candidaturas)"),
  re("convocatorias? (?:está |están |sigue |siguen )?abiertas?"),
  re("acepta(?:n)? solicitudes"),
  // ru
  re("при[её]м заявок (?:сейчас )?открыт"),
  re("заявки принимаются"),
  re("открыт[аоы]? для (?:заявок|подачи)"),
];

/** Sadece cümle hibe/program anıyorsa sayılan genel ifadeler */
const WEAK = [
  re("(?:şu an(?:da)?|hâlâ|hala|halen) açık(?:tır|tir)?"),
  re("(?:is|are) (?:now |currently |still )?open"),
  re("(?:currently|still|now) open"),
  re("(?:está|están|sigue|siguen) abiert[oa]s?"),
  re("(?:сейчас )?открыт[аоы]?"),
];
const GRANT_WORDS = re(
  "hibe\\p{L}*|destek\\p{L}*|program\\p{L}*|fon\\p{L}*|çağrı\\p{L}*|grants?|funding|fund|calls?|programmes?|scheme|subvenci\\p{L}*|ayudas?|convocatoria\\p{L}*|грант\\p{L}*|программ\\p{L}*|субсиди\\p{L}*|конкурс\\p{L}*",
);

/** Metin bir programın "açık" olduğunu söylüyor mu (dil fark etmeksizin) */
export function claimsOpen(sentence: string): boolean {
  // Türkçe (I -> ı, İ -> i) ve genel küçük harf: iki biçim de denenir
  return [sentence.toLocaleLowerCase("tr"), sentence.toLowerCase()].some(
    (text) => STRONG.some((p) => p.test(text)) || (GRANT_WORDS.test(text) && WEAK.some((p) => p.test(text))),
  );
}

const NOTE: Record<ReportLanguage, { general: string; program: (name: string) => string }> = {
  tr: { general: "Programların son başvuru tarihi doğrulanmadı.", program: (n) => `${n}: son başvuru tarihi doğrulanmadı.` },
  en: { general: "The application deadline of the programs was not verified.", program: (n) => `${n}: the application deadline was not verified.` },
  es: { general: "No se verificó la fecha límite de solicitud de los programas.", program: (n) => `${n}: no se verificó la fecha límite de solicitud.` },
  ru: { general: "Срок подачи заявок по программам не подтверждён.", program: (n) => `${n}: срок подачи заявок не подтверждён.` },
};

export const DEADLINE_FIX_MESSAGES: Record<ReportLanguage, (n: number) => string> = {
  tr: (n) => `Son başvuru tarihi doğrulanmamış programı "açık" diye anan ${n} cümle düzeltildi.`,
  en: (n) => `${n} sentence(s) calling a program with an unverified deadline "open" were corrected.`,
  es: (n) => `Se corrigieron ${n} frase(s) que llamaban «abierto» a un programa con fecha límite no verificada.`,
  ru: (n) => `Исправлено предложений, где программа с неподтверждённым сроком названа «открытой»: ${n}.`,
};

const mentions = (sentence: string, names: readonly string[]) => {
  const text = ` ${normalizeText(sentence)} `;
  return names.filter((name) => {
    const n = normalizeText(name);
    return n.length > 0 && text.includes(` ${n} `);
  });
};

/**
 * Cümle doğrulanmamış bir programı "açık" diye anıyorsa düzeltilmiş cümleyi,
 * yoksa null döner.
 */
export function fixDeadlineSentence(sentence: string, grants: GrantDeadlines, locale: ReportLanguage): string | null {
  if (!claimsOpen(sentence)) return null;
  if (mentions(sentence, grants.verified).length) return null;
  const unverified = mentions(sentence, grants.unverified);
  if (grants.verified.length && !unverified.length) return null;
  const note = NOTE[locale];
  return unverified.length ? note.program(unverified.join(", ")) : note.general;
}
