// Servisleri gerçek anahtarlarla birer kez dener: Tavily, Gemini, Groq ve
// tanım adımı (runDefineStep, Groq + hata olursa Gemini yedeği).
// Anahtar, istek ya da yanıt gövdesi yazdırmaz; hata özetinde anahtarlar maskelenir.
//
//   npm run smoke --workspace=@sra/agents                   (worker/.env.local, yoksa web/.env.local)
//   npm run smoke --workspace=@sra/agents -- ../../web/.env.local

import { createGroq } from "@ai-sdk/groq";
import { generateText } from "ai";
import { runDefineStep } from "../src/define.ts";
import { describeError } from "../src/errors.ts";
import { DEFAULT_GROQ_MODEL, getModel } from "../src/models.ts";
import { searchWeb } from "../src/search.ts";
import { loadEnv } from "./env.ts";

loadEnv(process.argv[2]);

function describe(error: unknown): string {
  const d = describeError(error);
  return [d.name, d.statusCode && `HTTP ${d.statusCode}`, d.model, d.message].filter(Boolean).join(", ");
}

const prompt = "Sadece 'tamam' yaz.";

// Her kontrol başarılıysa kısa bir açıklama döndürür, değilse hata fırlatır
const checks: [string, number, () => Promise<string>][] = [
  [
    "Tavily",
    30_000,
    async () => {
      const sources = await searchWeb("startup feasibility study", { maxResults: 1 });
      if (!sources.length) throw new Error("sonuç yok");
      return "çalıştı";
    },
  ],
  [
    "Gemini",
    30_000,
    async () => {
      const model = getModel("main", { ...process.env, MODEL_MAIN_PROVIDER: "google" });
      const { text } = await generateText({ model, prompt, maxOutputTokens: 300, maxRetries: 0 });
      if (!text.trim()) throw new Error("boş yanıt");
      return "çalıştı";
    },
  ],
  [
    "Groq",
    30_000,
    async () => {
      // Groq'un kendisini denemek için yedeğe düşen getModel yerine doğrudan sağlayıcı
      const groq = createGroq({ apiKey: process.env.GROQ_API_KEY });
      const model = groq(process.env.GROQ_MODEL?.trim() || DEFAULT_GROQ_MODEL);
      const { text } = await generateText({ model, prompt, maxOutputTokens: 300, maxRetries: 0 });
      if (!text.trim()) throw new Error("boş yanıt");
      return "çalıştı";
    },
  ],
  [
    "Tanım adımı (runDefineStep)",
    90_000,
    async () => {
      let fallbackNote = "";
      const model = getModel("fast", process.env, (error, primary, fallback) => {
        fallbackNote = ` [${primary.modelId} hata verdi (${describe(error)}), ${fallback.modelId} yedeği kullanıldı]`;
      });
      // ÖRNEK fikir
      const result = await runDefineStep(
        {
          locale: "tr",
          text: "Üniversite öğrencileri için ikinci el ders kitabı alım satım platformu; kampüste elden teslim, komisyonla gelir.",
        },
        { model },
      );
      const detail =
        result.status === "questions"
          ? `${result.questions.length} soru (tur ${result.round}): ${result.questions.map((q) => q.field).join(", ")}`
          : result.status === "definition"
            ? `"${result.definition.title}", eksik alan: ${result.missing.join(", ") || "yok"}, anahtar kelime: ${result.definition.keywords_tr.length} TR / ${result.definition.keywords_en.length} EN`
            : `gerekçe: ${result.reason}`;
      return `çalıştı -> ${result.status}: ${detail}${fallbackNote}`;
    },
  ],
];

function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error(`${ms / 1000} sn içinde yanıt gelmedi`)), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

let failed = 0;
for (const [name, timeoutMs, check] of checks) {
  try {
    console.log(`${name}: ${await withTimeout(check(), timeoutMs)}`);
  } catch (error) {
    failed++;
    console.log(`${name}: hata (${describe(error)})`);
  }
}
process.exit(failed ? 1 : 0);
