import { existsSync } from "node:fs";
import { resolve } from "node:path";

// worker/.env.local'ı yükler ve gerekli değişkenlerin varlığını kontrol eder.
// Değerler ASLA yazdırılmaz; eksikse sadece değişken adları söylenir.

export const REQUIRED_ENV = [
  "SUPABASE_URL",
  "SUPABASE_SECRET_KEY",
  "TAVILY_API_KEY",
  "GOOGLE_GENERATIVE_AI_API_KEY",
  "GROQ_API_KEY",
] as const;

export function loadWorkerEnv(env: NodeJS.ProcessEnv = process.env): void {
  const file = resolve(import.meta.dirname, "../.env.local");
  // Ortam değişkenleri zaten verilmişse (ör. sunucuda) dosya şart değil
  if (existsSync(file)) process.loadEnvFile(file);
  // web/.env.local'dan kopyalanan dosyalarda adres NEXT_PUBLIC_ önekiyle durabiliyor
  // (adres gizli değil); SUPABASE_URL yoksa onu kullan.
  if (!env.SUPABASE_URL?.trim() && env.NEXT_PUBLIC_SUPABASE_URL?.trim()) {
    env.SUPABASE_URL = env.NEXT_PUBLIC_SUPABASE_URL;
  }
  const missing = REQUIRED_ENV.filter((name) => !env[name]?.trim());
  if (missing.length) {
    throw new Error(`Eksik ortam değişkenleri: ${missing.join(", ")} (worker/.env.local, bkz. .env.example)`);
  }
}
