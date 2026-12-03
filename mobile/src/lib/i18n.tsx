import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { getLocales } from "expo-localization";
import * as SecureStore from "expo-secure-store";
import webEn from "../../../web/messages/en.json";
import webEs from "../../../web/messages/es.json";
import webRu from "../../../web/messages/ru.json";
import webTr from "../../../web/messages/tr.json";
import mobileEn from "../../messages/en.json";
import mobileEs from "../../messages/es.json";
import mobileRu from "../../messages/ru.json";
import mobileTr from "../../messages/tr.json";
import { loadFirstRun, markOnboarded, resetOnboarding, saveLocale, stageOf, type FirstRunState, type Stage } from "./first-run";
import { localeFromLanguage, translate, type Locale, type Messages, type Params } from "./translate";

// Metinler web ile aynı: web/messages/*.json doğrudan kullanılır (Auth, Score,
// Dashboard.recent...). Sadece mobile özgü olanlar mobile/messages altında, "Mobile" alanında.
// web/messages/es.json ve ru.json sadece mobilin (ve PDF'in) kullandığı alanları içerir;
// web arayüzü tr/en'dir. Eksik bir anahtar olursa İngilizcesi görünür (testler eksik bırakmaz).
const MESSAGES: Record<Locale, Messages> = {
  tr: { ...(webTr as Messages), ...(mobileTr as Messages) },
  en: { ...(webEn as Messages), ...(mobileEn as Messages) },
  es: { ...(webEn as Messages), ...(webEs as Messages), ...(mobileEs as Messages) },
  ru: { ...(webEn as Messages), ...(webRu as Messages), ...(mobileRu as Messages) },
};

type I18n = {
  locale: Locale;
  setLocale: (locale: Locale) => void;
  t: (key: string, params?: Params) => string;
  formatDate: (iso: string) => string;
  /** Tarih + saat (ör. sıfırlanma zamanı, link bitişi) */
  formatDateTime: (iso: string) => string;
  formatNumber: (value: number) => string;
};

type FirstRun = {
  /** null: depodan henüz okunmadı */
  stage: Stage | null;
  /** Dil ekranında bir seçeneğe dokunma: metinler o dile geçer, henüz kaydedilmez */
  previewLocale: (locale: Locale) => void;
  /** Dil ekranında Devam: dil kaydedilir, tanıtıma geçilir */
  chooseLocale: (locale: Locale) => void;
  finishOnboarding: () => void;
  /** Ayarlar > Tanıtımı tekrar izle */
  replayOnboarding: () => void;
};

const I18nContext = createContext<I18n | null>(null);
const FirstRunContext = createContext<FirstRun | null>(null);

export function I18nProvider({ children }: { children: ReactNode }) {
  const deviceLanguage = getLocales()[0]?.languageCode;
  // İlk çizimde telefonun dili (desteklenen dillerden biriyse), sonra kayıtlı seçim
  const [state, setState] = useState<FirstRunState>(() => ({
    locale: localeFromLanguage(deviceLanguage),
    localeChosen: false,
    onboarded: false,
  }));
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    void loadFirstRun(SecureStore, deviceLanguage).then((saved) => {
      if (!active) return;
      setState(saved);
      setLoaded(true);
    });
    return () => {
      active = false;
    };
  }, [deviceLanguage]);

  const setLocale = useCallback((next: Locale) => {
    setState((current) => ({ ...current, locale: next, localeChosen: true }));
    void saveLocale(SecureStore, next);
  }, []);

  const firstRun = useMemo<FirstRun>(
    () => ({
      stage: loaded ? stageOf(state) : null,
      previewLocale: (next) => setState((current) => ({ ...current, locale: next })),
      chooseLocale: setLocale,
      finishOnboarding: () => {
        setState((current) => ({ ...current, onboarded: true }));
        void markOnboarded(SecureStore);
      },
      replayOnboarding: () => {
        setState((current) => ({ ...current, onboarded: false }));
        void resetOnboarding(SecureStore);
      },
    }),
    [loaded, state, setLocale],
  );

  const { locale } = state;
  const value = useMemo<I18n>(() => {
    const messages = MESSAGES[locale];
    const dates = new Intl.DateTimeFormat(locale, { dateStyle: "medium" });
    const dateTimes = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeStyle: "short" });
    const numbers = new Intl.NumberFormat(locale, { maximumFractionDigits: 1 });
    return {
      locale,
      setLocale,
      t: (key, params) => translate(messages, key, params, locale),
      formatDate: (iso) => dates.format(new Date(iso)),
      formatDateTime: (iso) => dateTimes.format(new Date(iso)),
      formatNumber: (n) => numbers.format(n),
    };
  }, [locale, setLocale]);

  return (
    <I18nContext.Provider value={value}>
      <FirstRunContext.Provider value={firstRun}>{children}</FirstRunContext.Provider>
    </I18nContext.Provider>
  );
}

export function useI18n(): I18n {
  const value = useContext(I18nContext);
  if (!value) throw new Error("useI18n, I18nProvider içinde kullanılmalı");
  return value;
}

export function useFirstRun(): FirstRun {
  const value = useContext(FirstRunContext);
  if (!value) throw new Error("useFirstRun, I18nProvider içinde kullanılmalı");
  return value;
}
