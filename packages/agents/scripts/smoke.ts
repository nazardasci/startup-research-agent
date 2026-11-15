// Üç servisi (Tavily, Gemini, Groq) birer kez dener.
// Sadece "çalıştı" / "hata" yazar; anahtar, istek ya da yanıt içeriği yazdırmaz.
//
//   npm run smoke --workspace=@sra/agents                   (worker/.env.local, yoksa web/.env.local)
//   npm run smoke --workspace=@sra/agents -- ../../web/.env.local

import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { createGroq } from "@ai-sdk/groq";
import { APICallError, generateText } from "ai";
import { DEFAULT_GROQ_MODEL, getModel } from "../src/models.ts";
import { searchWeb } from "../src/search.ts";

const root = resolve(import.meta.dirname, "../../..");
const candidates = process.argv[2]
  ? [resolve(process.cwd(), process.argv[2])]
  : [resolve(root, "worker/.env.local"), resolve(root, "web/.env.local")];

const envFile = candidates.find((path) => existsSync(path));
if (!envFile) {
  console.log("Ortam dosyası bulunamadı (worker/.env.local veya web/.env.local).");
  process.exit(1);
}
// Değerleri process.env'e yükler; hiçbir şey yazdırmaz
process.loadEnvFile(envFile);
console.log(`Ortam dosyası: ${envFile.replace(root, ".")}`);

// Anahtar değerleri metinden silinir (hata mesajı anahtar içerirse diye)
const SECRETS = ["TAVILY_API_KEY", "GOOGLE_GENERATIVE_AI_API_KEY", "GROQ_API_KEY"]
  .map((name) => process.env[name]?.trim())
  .filter((value): value is string => Boolean(value));

function redact(text: string): string {
  return SECRETS.reduce((out, secret) => out.split(secret).join("***"), text).slice(0, 200);
}

// Hata özeti: hata türü, HTTP kodu ve anahtarlardan arındırılmış kısa mesaj
function describe(error: unknown): string {
  if (!(error instanceof Error)) return "bilinmeyen hata";
  const status = APICallError.isInstance(error) && error.statusCode ? `HTTP ${error.statusCode}, ` : "";
  const cause = error.cause instanceof Error ? ` / ${error.cause.message}` : "";
  return `${error.name}: ${status}${redact(error.message + cause)}`;
}

const prompt = "Sadece 'tamam' yaz.";

const checks: [string, () => Promise<boolean>][] = [
  [
    "Tavily",
    async () => (await searchWeb("startup feasibility study", { maxResults: 1 })).length > 0,
  ],
  [
    "Gemini",
    async () => {
      const model = getModel("main", { ...process.env, MODEL_MAIN_PROVIDER: "google" });
      const { text } = await generateText({ model, prompt, maxOutputTokens: 300, maxRetries: 0 });
      return text.trim().length > 0;
    },
  ],
  [
    "Groq",
    async () => {
      // Groq'un kendisini denemek için yedeğe düşen getModel yerine doğrudan sağlayıcı
      const groq = createGroq({ apiKey: process.env.GROQ_API_KEY });
      const model = groq(process.env.GROQ_MODEL?.trim() || DEFAULT_GROQ_MODEL);
      const { text } = await generateText({ model, prompt, maxOutputTokens: 300, maxRetries: 0 });
      return text.trim().length > 0;
    },
  ],
];

// Her servis için üst süre: takılan bir istek testi kilitlemesin
const TIMEOUT_MS = 30_000;
function withTimeout<T>(promise: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${TIMEOUT_MS / 1000} sn içinde yanıt gelmedi`)), TIMEOUT_MS);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

let failed = 0;
for (const [name, check] of checks) {
  try {
    const ok = await withTimeout(check());
    if (!ok) failed++;
    console.log(`${name}: ${ok ? "çalıştı" : "hata (boş yanıt)"}`);
  } catch (error) {
    failed++;
    console.log(`${name}: hata (${describe(error)})`);
  }
}
process.exit(failed ? 1 : 0);
