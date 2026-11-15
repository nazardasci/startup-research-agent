import { createGoogle } from "@ai-sdk/google";
import { createGroq } from "@ai-sdk/groq";
import { APICallError, wrapLanguageModel, type LanguageModelMiddleware } from "ai";
import { describeError } from "./errors.ts";

// Tek model katmanı: ajanlar modeli doğrudan değil getModel() ile alır.
//
//   getModel("main") -> ana ajan (varsayılan: Gemini Flash)
//   getModel("fast") -> alt ajanlar ve tanım çıkarma (varsayılan: Groq)
//
// Hangi rolün hangi sağlayıcıyı kullanacağı ve model adları ortam
// değişkenleriyle değiştirilebilir (bkz. .env.example). Groq bir API hatası
// verirse (429 hız sınırı, 400 json_validate_failed, 5xx...) aynı istek
// otomatik olarak Gemini ile tekrarlanır.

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

/** Hata bir API çağrısı hatası mı (HTTP yanıtı ya da bağlantı hatası)? */
export function isApiError(error: unknown): boolean {
  return APICallError.isInstance(error);
}

/** Yedeğe geçerken çağrılır; varsayılan: anahtarsız, kısaltılmış uyarı logu. */
export type FallbackListener = (error: unknown, primary: AgentModel, fallback: AgentModel) => void;

const logFallback: FallbackListener = (error, primary, fallback) => {
  console.warn(
    `[model] ${primary.provider}/${primary.modelId} hata verdi, ${fallback.provider}/${fallback.modelId} ile tekrar deneniyor:`,
    JSON.stringify(describeError(error)),
  );
};

/**
 * primary bir API hatası verirse aynı isteği (aynı parametrelerle) fallback
 * modeline gönderen sarmalayıcı. API hatası olmayanlar (ör. kod hatası)
 * olduğu gibi fırlatılır.
 */
export function withFallback(
  primary: AgentModel,
  fallback: AgentModel,
  onFallback: FallbackListener = logFallback,
): AgentModel {
  const middleware: LanguageModelMiddleware = {
    wrapGenerate: async ({ doGenerate, params }) => {
      try {
        return await doGenerate();
      } catch (error) {
        if (!isApiError(error)) throw error;
        onFallback(error, primary, fallback);
        return fallback.doGenerate(params);
      }
    },
    wrapStream: async ({ doStream, params }) => {
      try {
        return await doStream();
      } catch (error) {
        if (!isApiError(error)) throw error;
        onFallback(error, primary, fallback);
        return fallback.doStream(params);
      }
    },
  };
  return wrapLanguageModel({ model: primary, middleware });
}

/** Başarılı her model çağrısının token kullanımı (maliyet tahmini için). */
export type UsageRecord = { provider: string; modelId: string; inputTokens: number; outputTokens: number };
export type UsageListener = (usage: UsageRecord) => void;

/** Modelin her başarılı çağrısında kullanımı bildiren sarmalayıcı. */
export function withUsage(model: AgentModel, onUsage?: UsageListener): AgentModel {
  if (!onUsage) return model;
  return wrapLanguageModel({
    model,
    middleware: {
      wrapGenerate: async ({ doGenerate }) => {
        const result = await doGenerate();
        onUsage({
          provider: model.provider,
          modelId: model.modelId,
          inputTokens: result.usage.inputTokens.total ?? 0,
          outputTokens: result.usage.outputTokens.total ?? 0,
        });
        return result;
      },
    },
  });
}

/**
 * Role göre dil modeli döndürür. Groq seçiliyse API hatasında Gemini'ye düşer.
 * onUsage verilirse kullanım, isteği gerçekten yanıtlayan modelin adıyla bildirilir.
 *
 *   const { text } = await generateText({ model: getModel("fast"), prompt });
 */
export function getModel(
  role: ModelRole,
  env: ModelEnv = process.env,
  onFallback: FallbackListener = logFallback,
  onUsage?: UsageListener,
): AgentModel {
  const gemini = withUsage(geminiModel(env), onUsage);
  if (resolveProvider(role, env) === "google") return gemini;
  return withFallback(withUsage(groqModel(env), onUsage), gemini, onFallback);
}
