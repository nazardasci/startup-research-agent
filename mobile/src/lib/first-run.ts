import { isLocale, localeFromLanguage, type Locale } from "./translate.ts";

// İlk açılış akışı (saf; node --test ile sınanır, depolama dışarıdan verilir):
//   1. Dil seçimi: kayıtlı dil yoksa gösterilir; telefonun dili desteklenen
//      dillerden biriyse o önceden seçili gelir.
//   2. Tanıtım (3 ekran): dil seçiminden sonra, girişten önce, sadece bir kez.
//      Ayarlar > "Tanıtımı tekrar izle" bayrağı sıfırlar.
//   3. Uygulama (giriş ya da sekmeler).

export const LOCALE_KEY = "sra.locale";
export const ONBOARDED_KEY = "sra.onboarded";

/** expo-secure-store ile aynı biçim (testte bellek içi sahte depo) */
export type KeyValueStore = {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
};

export type FirstRunState = {
  locale: Locale;
  /** Kullanıcı dili kendisi seçti mi (yoksa dil ekranı gösterilir) */
  localeChosen: boolean;
  onboarded: boolean;
};

export type Stage = "language" | "onboarding" | "app";

export function stageOf(state: Pick<FirstRunState, "localeChosen" | "onboarded">): Stage {
  if (!state.localeChosen) return "language";
  if (!state.onboarded) return "onboarding";
  return "app";
}

/** Depo okunamazsa (ör. kilitli cihaz) ilk açılış gibi davranılır; uygulama yine açılır. */
async function read(store: KeyValueStore, key: string): Promise<string | null> {
  try {
    return await store.getItemAsync(key);
  } catch {
    return null;
  }
}

export async function loadFirstRun(store: KeyValueStore, deviceLanguage: string | null | undefined): Promise<FirstRunState> {
  const [saved, onboarded] = await Promise.all([read(store, LOCALE_KEY), read(store, ONBOARDED_KEY)]);
  return {
    locale: isLocale(saved) ? saved : localeFromLanguage(deviceLanguage),
    localeChosen: isLocale(saved),
    onboarded: onboarded === "1",
  };
}

export async function saveLocale(store: KeyValueStore, locale: Locale): Promise<void> {
  await store.setItemAsync(LOCALE_KEY, locale).catch(() => {});
}

export async function markOnboarded(store: KeyValueStore): Promise<void> {
  await store.setItemAsync(ONBOARDED_KEY, "1").catch(() => {});
}

/** Ayarlar > Tanıtımı tekrar izle */
export async function resetOnboarding(store: KeyValueStore): Promise<void> {
  await store.deleteItemAsync(ONBOARDED_KEY).catch(() => {});
}

/**
 * İşin rapor dili olarak sunucuya gönderilecek dil. tr/en için gönderilmez:
 * sunucu Ayarlar'daki varsayılan rapor dilini (profil) kullanır. es/ru'da
 * işler (ön tarama, iyileştirme, derin araştırma) o dilde açılır.
 */
export function jobLocaleFor(locale: Locale): "es" | "ru" | undefined {
  return locale === "es" || locale === "ru" ? locale : undefined;
}
