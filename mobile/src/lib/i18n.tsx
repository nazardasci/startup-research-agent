import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { getLocales } from "expo-localization";
import * as SecureStore from "expo-secure-store";
import webEn from "../../../web/messages/en.json";
import webTr from "../../../web/messages/tr.json";
import mobileEn from "../../messages/en.json";
import mobileTr from "../../messages/tr.json";
import { localeFromLanguage, translate, type Locale, type Messages, type Params } from "./translate";

// Metinler web ile aynı: web/messages/*.json doğrudan kullanılır (Auth, Score,
// Dashboard.recent...). Sadece mobile özgü olanlar mobile/messages altında, "Mobile" alanında.
const MESSAGES: Record<Locale, Messages> = {
  tr: { ...(webTr as Messages), ...(mobileTr as Messages) },
  en: { ...(webEn as Messages), ...(mobileEn as Messages) },
};

const LOCALE_KEY = "sra.locale";

type I18n = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: string, params?: Params) => string;
  formatDate: (iso: string) => string;
  /** Tarih + saat (ör. sıfırlanma zamanı, link bitişi) */
  formatDateTime: (iso: string) => string;
  formatNumber: (value: number) => string;
};

const I18nContext = createContext<I18n | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  // Varsayılan: telefonun dili; kullanıcı Ayarlar'dan seçerse o saklanır
  const [locale, setLocaleState] = useState<Locale>(() => localeFromLanguage(getLocales()[0]?.languageCode));

  useEffect(() => {
    SecureStore.getItemAsync(LOCALE_KEY)
      .then((saved) => {
        if (saved === "tr" || saved === "en") setLocaleState(saved);
      })
      .catch(() => {});
  }, []);

  const setLocale = useCallback((next: Locale) => {
    setLocaleState(next);
    SecureStore.setItemAsync(LOCALE_KEY, next).catch(() => {});
  }, []);

  const value = useMemo<I18n>(() => {
    const messages = MESSAGES[locale];
    const dates = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });
    const dateTimes = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
    const numbers = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
    return {
      locale,
      setLocale,
      t: (key, params) => translate(messages, key, params),
      formatDate: (iso) => dates.format(new Date(iso)),
      formatDateTime: (iso) => dateTimes.format(new Date(iso)),
      formatNumber: (n) => numbers.format(n),
    };
  }, [locale, setLocale]);

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  const value = useContext(I18nContext);
  if (!value) throw new Error("useI18n, I18nProvider içinde kullanılmalı");
  return value;
}
