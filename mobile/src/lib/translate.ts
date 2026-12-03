// Saf çeviri yardımcıları (React Native'e bağlı değil; node --test ile sınanır).
// Metinler web/messages/*.json (ortak) + mobile/messages/*.json ("Mobile" alanı).

/** Uygulamanın dilleri. Raporlar da bu dilde yazılır (web arayüzü sadece tr/en). */
export type Locale = "tr" | "en" | "es" | "ru";
export const LOCALES: readonly Locale[] = ["tr", "en", "es", "ru"];
export const isLocale = (value: unknown): value is Locale => typeof value === "string" && (LOCALES as readonly string[]).includes(value);

/** Dil seçicide her dil kendi adıyla gösterilir (arayüz dilinden bağımsız) */
export const LOCALE_NAMES: Record<Locale, string> = { tr: "Türkçe", en: "English", es: "Español", ru: "Русский" };

export type PluralCategory = "one" | "few" | "many" | "other";

/** CLDR çoğul kuralı (tam sayılar): tr/en/es 1 -> one; ru 1/21 -> one, 2-4 -> few, diğerleri many */
export function pluralCategory(locale: Locale, n: number): PluralCategory {
  if (locale !== "ru") return n === 1 ? "one" : "other";
  if (!Number.isInteger(n)) return "other";
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return "one";
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return "few";
  return "many";
}
export type Messages = { [key: string]: string | Messages };
export type Params = Record<string, string | number>;

export function lookup(messages: Messages, key: string): string | Messages | undefined {
  return key
    .split(".")
    .reduce<string | Messages | undefined>((node, part) => (node && typeof node === "object" ? node[part] : undefined), messages);
}

/**
 * "a.b" anahtarının metni. Web (next-intl) ile aynı ICU biçiminin kullandığımız kısmı:
 *   {ad}                                   -> params.ad
 *   {count, plural, =0 {..} one {# ..} other {# ..}}  -> sayıya göre seçenek; # = sayı
 * Yoksa anahtarın kendisi döner.
 */
export function translate(messages: Messages, key: string, params?: Params, locale: Locale = "en"): string {
  const text = lookup(messages, key);
  if (typeof text !== "string") return key;
  return format(text, params ?? {}, undefined, locale);
}

/** text[open] "{" ise eşleşen "}" konumu; yoksa -1 */
function closing(text: string, open: number): number {
  let depth = 0;
  for (let i = open; i < text.length; i++) {
    if (text[i] === "{") depth++;
    else if (text[i] === "}" && --depth === 0) return i;
  }
  return -1;
}

export function format(text: string, params: Params, count?: number, locale: Locale = "en"): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const ch = text[i];
    if (ch === "{") {
      const end = closing(text, i);
      if (end < 0) return out + text.slice(i);
      const whole = text.slice(i, end + 1);
      out += argument(text.slice(i + 1, end), params, locale) ?? whole;
      i = end + 1;
    } else {
      // Çoğul seçeneğinin içindeki # sayının kendisi
      out += ch === "#" && count !== undefined ? String(count) : ch;
      i++;
    }
  }
  return out;
}

function argument(inner: string, params: Params, locale: Locale): string | null {
  const match = /^\s*(\w+)\s*(?:,\s*plural\s*,([\s\S]*))?$/.exec(inner);
  if (!match) return null;
  const [, name, options] = match;
  if (!(name in params)) return null;
  if (options === undefined) return String(params[name]);
  const value = Number(params[name]);
  const choices = new Map<string, string>();
  let i = 0;
  while (i < options.length) {
    const selector = /^\s*(=?\w+)\s*/.exec(options.slice(i));
    if (!selector) break;
    const open = i + selector[0].length;
    if (options[open] !== "{") break;
    const end = closing(options, open);
    if (end < 0) break;
    choices.set(selector[1], options.slice(open + 1, end));
    i = end + 1;
  }
  // =N tam eşleşme, sonra dilin çoğul kategorisi (ru: one/few/many), yoksa other
  const chosen = choices.get(`=${value}`) ?? choices.get(pluralCategory(locale, value)) ?? choices.get("other");
  return chosen === undefined ? null : format(chosen, params, value, locale);
}

/** Telefonun dili desteklenen dillerden biriyse o, değilse en */
export function localeFromLanguage(languageCode: string | null | undefined): Locale {
  const code = languageCode?.toLowerCase().split(/[-_]/)[0];
  return isLocale(code) ? code : "en";
}
