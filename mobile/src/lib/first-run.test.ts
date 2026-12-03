/// <reference types="node" />
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  jobLocaleFor,
  loadFirstRun,
  LOCALE_KEY,
  markOnboarded,
  ONBOARDED_KEY,
  resetOnboarding,
  saveLocale,
  stageOf,
  type KeyValueStore,
} from "./first-run.ts";

// İlk açılış akışı: dil seçimi -> tanıtım (bir kez) -> uygulama.
// Depo bellek içi SAHTE bir depodur (expo-secure-store ile aynı biçim).

function memoryStore(initial: Record<string, string> = {}) {
  const data = new Map(Object.entries(initial));
  const store: KeyValueStore = {
    getItemAsync: async (key) => data.get(key) ?? null,
    setItemAsync: async (key, value) => void data.set(key, value),
    deleteItemAsync: async (key) => void data.delete(key),
  };
  return { store, data };
}

test("ilk açılış: dil seçimi gösterilir, telefonun dili önceden seçilidir", async () => {
  const { store } = memoryStore();
  const state = await loadFirstRun(store, "ru");
  assert.deepEqual(state, { locale: "ru", localeChosen: false, onboarded: false });
  assert.equal(stageOf(state), "language");
  // Desteklenmeyen telefon dili: İngilizce önerilir
  assert.equal((await loadFirstRun(store, "de")).locale, "en");
});

test("dil seçimi kaydedilir ve sonraki açılışta telefonun dilinden önce gelir", async () => {
  const { store, data } = memoryStore();
  await saveLocale(store, "es");
  assert.equal(data.get(LOCALE_KEY), "es");
  const state = await loadFirstRun(store, "tr");
  assert.equal(state.locale, "es");
  assert.equal(state.localeChosen, true);
  assert.equal(stageOf(state), "onboarding");
});

test("kayıtlı değer geçersizse (eski sürüm, bozuk) dil yeniden sorulur", async () => {
  const { store } = memoryStore({ [LOCALE_KEY]: "de" });
  const state = await loadFirstRun(store, "tr");
  assert.equal(state.locale, "tr");
  assert.equal(stageOf(state), "language");
});

test("tanıtım bir kez gösterilir; Ayarlar'dan tekrar izlenebilir", async () => {
  const { store, data } = memoryStore({ [LOCALE_KEY]: "tr" });
  assert.equal(stageOf(await loadFirstRun(store, "tr")), "onboarding");
  await markOnboarded(store);
  assert.equal(data.get(ONBOARDED_KEY), "1");
  // Sonraki her açılış doğrudan uygulamaya
  assert.equal(stageOf(await loadFirstRun(store, "tr")), "app");
  assert.equal(stageOf(await loadFirstRun(store, "tr")), "app");
  // Tanıtımı tekrar izle
  await resetOnboarding(store);
  const replay = await loadFirstRun(store, "tr");
  assert.equal(stageOf(replay), "onboarding");
  assert.equal(replay.locale, "tr", "dil seçimi korunur");
});

test("depo okunamazsa uygulama yine açılır (ilk açılış gibi), yazma hatası yutulur", async () => {
  const broken: KeyValueStore = {
    getItemAsync: async () => {
      throw new Error("kilitli");
    },
    setItemAsync: async () => {
      throw new Error("kilitli");
    },
    deleteItemAsync: async () => {
      throw new Error("kilitli");
    },
  };
  assert.equal(stageOf(await loadFirstRun(broken, "es")), "language");
  await saveLocale(broken, "es");
  await markOnboarded(broken);
  await resetOnboarding(broken);
});

test("iş dili: arayüz es/ru ise o dil gönderilir, tr/en'de profil varsayılanı kullanılır", () => {
  assert.equal(jobLocaleFor("es"), "es");
  assert.equal(jobLocaleFor("ru"), "ru");
  assert.equal(jobLocaleFor("tr"), undefined);
  assert.equal(jobLocaleFor("en"), undefined);
});
