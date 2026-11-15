import { hasLocale } from "next-intl";
import { routing } from "../../i18n/routing.ts";

// Server Action'lar ve route handler'lar locale'i root params / requestLocale'den
// OKUYAMAZ (Next.js: "next/root-params ... inside a Server Action is not
// supported"). Bu yüzden getLocale(), parametresiz getTranslations() vb.
// kullanılmaz; istemci locale'i parametre olarak gönderir ve burada doğrulanır.
// Çeviri gerekirse: getTranslations({ locale, namespace }).
// Kural src/i18n/server-actions.test.ts ile denetlenir.

export type AppLocale = (typeof routing.locales)[number];

/** Geçerli bir dil ise onu, değilse null döndürür. */
export function parseLocale(value: unknown): AppLocale | null {
  return hasLocale(routing.locales, value) ? value : null;
}

/** Geçerli bir dil ise onu, değilse varsayılan dili döndürür. */
export function localeOrDefault(value: unknown): AppLocale {
  return parseLocale(value) ?? routing.defaultLocale;
}
