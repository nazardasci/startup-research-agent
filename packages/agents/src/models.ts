import { createGoogle } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { APICallError, wrapLanguageModel, type LanguageModelMiddleware } from "ai";

// Tek model katmanı: ajanlar modeli doğrudan değil getModel() ile alır.
//
//   getModel("main") -> ana ajan (varsayılan: Gemini Flash)
//   getModel("fast") -> alt ajanlar ve tanım çıkarma (varsayılan: Groq)
//
// Hangi rolün hangi sağlayıcıyı kullanacağı ve model adları ortam
// değişkenleriyle değiştirilebilir (bkz. .env.example). Groq hız sınırına
// (HTTP 429) takılırsa aynı istek otomatik olarak Gemini ile tekrarlanır.

export type ModelRole = "main" | "fast";
export type ProviderName = "google" | "groq";

/** Ortam değişkenleri (testte process.env yerine sahte değer verilebilir). */
export type ModelEnv = Record<string, string | undefined>;

// Varsayılanlar: sabit model adları (2026-11-15'te ücretsiz katmanda denendi).
// "gemini-flash-latest" takma adı en yeni modele gittiği için yanıt vermediği
// oldu; bu yüzden sabit sürüm kullanıyoruz. GEMINI_MODEL / GROQ_MODEL ile değişir.
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash";
export const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b";

const DEFAULT_PROVIDER: Record<ModelRole, ProviderName> = {
  main: "google",
  fast: "groq",
};

const ROLE_ENV: Record<ModelRole, string> = {
  main: "MODEL_MAIN_PROVIDER",
  fast: "MODEL_FAST_PROVIDER",
};

/** Rol için hangi sağlayıcının kullanılacağı (ortam değişkeni ya da varsayılan). */
export function resolveProvider(role: ModelRole, env: ModelEnv = process.env): ProviderName {
  const raw = env[ROLE_ENV[role]]?.trim().toLowerCase();
  if (!raw) return DEFAULT_PROVIDER[role];
  if (raw === "google" || raw === "groq") return raw;
  throw new Error(`${ROLE_ENV[role]} "google" ya da "groq" olmalı (verilen: "${raw}")`);
}

function geminiModel(env: ModelEnv) {
  // apiKey verilmezse sağlayıcı GOOGLE_GENERATIVE_AI_API_KEY'i kendisi okur;
  // testte sahte env geçebilmek için açıkça veriyoruz.
  const google = createGoogle({ apiKey: env.GOOGLE_GENERATIVE_AI_API_KEY });
  return google(env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL);
}

function groqModel(env: ModelEnv) {
  const groq = createGroq({ apiKey: env.GROQ_API_KEY });
  return groq(env.GROQ_MODEL?.trim() || DEFAULT_GROQ_MODEL);
}

/** Model katmanında kullanılan dil modeli tipi. */
export type AgentModel = ReturnType<typeof geminiModel>;

/** Hata bir hız sınırı (HTTP 429) hatası mı? */
export function isRateLimitError(error: unknown): boolean {
  return APICallError.isInstance(error) && error.statusCode === 429;
}

/**
 * primary 429 verirse aynı isteği (aynı parametrelerle) fallback modeline
 * gönderen sarmalayıcı. Diğer hatalar olduğu gibi fırlatılır.
 */
export function withRateLimitFallback(primary: AgentModel, fallback: AgentModel): AgentModel {
  const middleware: LanguageModelMiddleware = {
    wrapGenerate: async ({ doGenerate, params }) => {
      try {
        return await doGenerate();
      } catch (error) {
        if (!isRateLimitError(error)) throw error;
        return fallback.doGenerate(params);
      }
    },
    wrapStream: async ({ doStream, params }) => {
      try {
        return await doStream();
      } catch (error) {
        if (!isRateLimitError(error)) throw error;
        return fallback.doStream(params);
      }
    },
  };
  return wrapLanguageModel({ model: primary, middleware });
}

/**
 * Role göre dil modeli döndürür. Groq seçiliyse 429'da Gemini'ye düşer.
 *
 *   const { text } = await generateText({ model: getModel("fast"), prompt });
 */
export function getModel(role: ModelRole, env: ModelEnv = process.env): AgentModel {
  if (resolveProvider(role, env) === "google") return geminiModel(env);
  return withRateLimitFallback(groqModel(env), geminiModel(env));
}
