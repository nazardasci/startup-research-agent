import * as SecureStore from "expo-secure-store";

// Supabase oturumu için expo-secure-store (iOS Keychain / Android Keystore).
// SecureStore bir değerde ~2048 bayttan fazlasını saklamaz; oturum JSON'u bundan
// büyük olabildiği için parçalara bölünür: "<anahtar>.n" parça sayısı,
// "<anahtar>.0", "<anahtar>.1"... parçalar.
const CHUNK = 1800;

const countKey = (key: string) => `${key}.n`;
const partKey = (key: string, i: number) => `${key}.${i}`;

async function count(key: string): Promise<number> {
  const raw = await SecureStore.getItemAsync(countKey(key));
  const n = raw === null ? 0 : Number(raw);
  return Number.isInteger(n) && n > 0 ? n : 0;
}

async function removeParts(key: string, from: number, to: number) {
  await Promise.all(Array.from({ length: Math.max(0, to - from) }, (_, i) => SecureStore.deleteItemAsync(partKey(key, from + i))));
}

export const secureStorage = {
  async getItem(key: string): Promise<string | null> {
    const n = await count(key);
    if (!n) return null;
    const parts = await Promise.all(Array.from({ length: n }, (_, i) => SecureStore.getItemAsync(partKey(key, i))));
    return parts.every((part) => part !== null) ? parts.join("") : null;
  },
  async setItem(key: string, value: string): Promise<void> {
    const old = await count(key);
    const parts = Array.from({ length: Math.ceil(value.length / CHUNK) || 1 }, (_, i) => value.slice(i * CHUNK, (i + 1) * CHUNK));
    await Promise.all(parts.map((part, i) => SecureStore.setItemAsync(partKey(key, i), part)));
    await SecureStore.setItemAsync(countKey(key), String(parts.length));
    await removeParts(key, parts.length, old);
  },
  async removeItem(key: string): Promise<void> {
    const n = await count(key);
    await SecureStore.deleteItemAsync(countKey(key));
    await removeParts(key, 0, n);
  },
};
