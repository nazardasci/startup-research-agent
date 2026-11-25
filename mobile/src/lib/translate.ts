// Saf çeviri yardımcıları (React Native'e bağlı değil; node --test ile sınanır).
// Metinler web/messages/*.json (ortak) + mobile/messages/*.json ("Mobile" alanı).

export type Locale = "tr" | "en";
export const LOCALES: readonly Locale[] = ["tr", "en"];
export type Messages = { [key: string]: string | Messages };
export type Params = Record<string, string | number>;

export function lookup(messages: Messages, key: string): string | Messages | undefined {
  return key
    .split(".")
    .reduce<string | Messages | undefined>((node, part) => (node && typeof node === "object" ? node[part] : undefined), messages);
}

/** "a.b" anahtarının metni; {ad} yer tutucuları params ile doldurulur. Yoksa anahtarın kendisi döner. */
export function translate(messages: Messages, key: string, params?: Params): string {
  const text = lookup(messages, key);
  if (typeof text !== "string") return key;
  return params ? text.replace(/\{(\w+)\}/g, (match, name: string) => (name in params ? String(params[name]) : match)) : text;
}

/** Telefonun dili Türkçe ise tr, değilse en */
export function localeFromLanguage(languageCode: string | null | undefined): Locale {
  return languageCode?.toLowerCase() === "tr" ? "tr" : "en";
}
