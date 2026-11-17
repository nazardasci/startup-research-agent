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
//
// Ana ajan (main, Gemini) bir yedek zinciriyle çalışır (withChain):
//   1. GEMINI_MODEL (gemini-3.5-flash): 503/429/zaman aşımında 2 kez kısa
//      bekleyip yeniden denenir,
//   2. olmazsa GEMINI_LITE_MODEL (gemini-3.1-flash-lite), aynı kuralla,
//   3. o da olmazsa Groq (GROQ_MODEL, openai/gpt-oss-120b).
// Zincir son başarılı modeli hatırlar: aynı işteki sonraki çağrılar oradan başlar.

export type ModelRole = "main" | "fast";
export type ProviderName = "google" | "groq";

/** Ortam değişkenleri (testte process.env yerine sahte değer verilebilir). */
export type ModelEnv = Record<string, string | undefined>;

// Varsayılanlar: sabit model adları (2026-11-15'te ücretsiz katmanda denendi).
// "gemini-flash-latest" takma adı en yeni modele gittiği için yanıt vermediği
// oldu; bu yüzden sabit sürüm kullanıyoruz. GEMINI_MODEL / GROQ_MODEL ile değişir.
export const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash";
export const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b";
// Daha hafif Gemini: 2026-11-17'de AI Studio anahtarıyla gerçek çağrıyla denendi
// (gemini-2.5-flash-lite yeni kullanıcılara kapalı, 404). GEMINI_LITE_MODEL ile değişir.
export const DEFAULT_GEMINI_LITE_MODEL = "gemini-3.1-flash-lite";

/** Ana ajan zinciri: her modelde yeniden deneme öncesi bekleme (ms) */
export const CHAIN_RETRY_DELAYS_MS = [5_000, 15_000];
/** Ana ajan zinciri: tek denemenin zaman aşımı */
export const CHAIN_ATTEMPT_TIMEOUT_MS = 120_000;
/** 429/503 yanıtındaki retry-after en fazla bu kadar beklenir */
export const MAX_RETRY_AFTER_MS = 60_000;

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

function geminiModel(env: ModelEnv, lite = false) {
  // apiKey verilmezse sağlayıcı GOOGLE_GENERATIVE_AI_API_KEY'i kendisi okur;
  // testte sahte env geçebilmek için açıkça veriyoruz.
  const google = createGoogle({ apiKey: env.GOOGLE_GENERATIVE_AI_API_KEY });
  if (lite) return google(env.GEMINI_LITE_MODEL?.trim() || DEFAULT_GEMINI_LITE_MODEL);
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

// ---------- Yedek zinciri (ana ajan) ----------

/** Zincirin kendi koyduğu deneme zaman aşımı (dışarıdan gelen iptal değil) */
export class AttemptTimeoutError extends Error {
  constructor(ms: number) {
    super(`model yanıtı ${Math.round(ms / 1000)} sn içinde gelmedi`);
    this.name = "AttemptTimeoutError";
  }
}

/** Aynı modelle yeniden denemeye değer mi? (503, 429, diğer 5xx, bağlantı hatası, zaman aşımı) */
export function isRetryableError(error: unknown): boolean {
  if (error instanceof AttemptTimeoutError) return true;
  return APICallError.isInstance(error) && error.isRetryable;
}

/** 429/503 yanıtındaki retry-after (sn) -> ms (en fazla MAX_RETRY_AFTER_MS); yoksa null */
export function retryAfterMs(error: unknown): number | null {
  if (!APICallError.isInstance(error)) return null;
  const raw = error.responseHeaders?.["retry-after"];
  const seconds = raw ? Number(raw) : NaN;
  return Number.isFinite(seconds) && seconds >= 0 ? Math.min(seconds * 1000, MAX_RETRY_AFTER_MS) : null;
}

/** Aynı modelle yeniden denemeden önce çağrılır (loglamak için) */
export type RetryListener = (error: unknown, model: AgentModel, attempt: number, delayMs: number) => void;

export type ChainStep = { model: AgentModel; retries: number };
export type ChainOptions = {
  onFallback?: FallbackListener;
  onRetry?: RetryListener;
  /** n. yeniden denemeden önce bekleme; retry-after daha uzunsa o beklenir */
  delaysMs?: number[];
  attemptTimeoutMs?: number;
  /** Testte beklemeyi atlamak için */
  sleep?: (ms: number) => Promise<void>;
};

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/**
 * Modelleri sırayla dener. Her modelde yeniden denenebilir hatada
 * (isRetryableError) step.retries kez bekleyip tekrar dener; olmazsa ya da
 * hata başka bir API hatasıysa (ör. 400) sonraki modele geçer. API hatası
 * olmayanlar (kod hatası, dışarıdan iptal) olduğu gibi fırlatılır.
 * Başarılı olan model hatırlanır; sonraki çağrılar ondan başlar.
 */
export function withChain(steps: ChainStep[], options: ChainOptions = {}): AgentModel {
  if (steps.length === 0) throw new Error("withChain: en az bir model gerekli");
  const delays = options.delaysMs ?? CHAIN_RETRY_DELAYS_MS;
  const timeoutMs = options.attemptTimeoutMs ?? CHAIN_ATTEMPT_TIMEOUT_MS;
  const sleep = options.sleep ?? defaultSleep;
  const onFallback = options.onFallback ?? logFallback;
  let start = 0;

  async function attempt<T>(outer: AbortSignal | undefined, call: (signal: AbortSignal) => PromiseLike<T>): Promise<T> {
    const timer = new AbortController();
    const handle = setTimeout(() => timer.abort(), timeoutMs);
    const signal = outer ? AbortSignal.any([outer, timer.signal]) : timer.signal;
    try {
      return await call(signal);
    } catch (error) {
      if (timer.signal.aborted && !outer?.aborted) throw new AttemptTimeoutError(timeoutMs);
      throw error;
    } finally {
      clearTimeout(handle);
    }
  }

  async function run<T>(
    outer: AbortSignal | undefined,
    call: (model: AgentModel, signal: AbortSignal) => PromiseLike<T>,
  ): Promise<T> {
    let lastError: unknown;
    for (let i = start; i < steps.length; i++) {
      const step = steps[i];
      if (i > start) onFallback(lastError, steps[i - 1].model, step.model);
      for (let n = 0; n <= step.retries; n++) {
        try {
          const result = await attempt(outer, (signal) => call(step.model, signal));
          start = i;
          return result;
        } catch (error) {
          if (outer?.aborted) throw error;
          if (!isApiError(error) && !(error instanceof AttemptTimeoutError)) throw error;
          lastError = error;
          if (!isRetryableError(error) || n === step.retries) break;
          const delay = Math.max(delays[Math.min(n, delays.length - 1)] ?? 0, retryAfterMs(error) ?? 0);
          options.onRetry?.(error, step.model, n + 1, delay);
          await sleep(delay);
        }
      }
    }
    throw lastError;
  }

  const middleware: LanguageModelMiddleware = {
    wrapGenerate: ({ params }) =>
      run(params.abortSignal, (model, abortSignal) => model.doGenerate({ ...params, abortSignal })),
    wrapStream: ({ params }) =>
      run(params.abortSignal, (model, abortSignal) => model.doStream({ ...params, abortSignal })),
  };
  return wrapLanguageModel({ model: steps[0].model, middleware });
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
 * Role göre dil modeli döndürür.
 *   - main + Gemini: yedek zinciri flash -> flash-lite -> Groq (withChain)
 *   - Groq seçiliyse: API hatasında Gemini'ye düşer (withFallback)
 *   - fast + Gemini: sadece Gemini
 * onUsage verilirse kullanım, isteği gerçekten yanıtlayan modelin adıyla bildirilir.
 *
 *   const { text } = await generateText({ model: getModel("fast"), prompt });
 */
export function getModel(
  role: ModelRole,
  env: ModelEnv = process.env,
  onFallback: FallbackListener = logFallback,
  onUsage?: UsageListener,
  onRetry?: RetryListener,
  /** Zincir ayarı (ör. kullanıcı beklerken kısa deneme süresi) */
  chain: Pick<ChainOptions, "attemptTimeoutMs" | "delaysMs"> = {},
): AgentModel {
  const gemini = withUsage(geminiModel(env), onUsage);
  if (resolveProvider(role, env) === "google") {
    if (role !== "main") return gemini;
    return withChain(
      [
        { model: gemini, retries: 2 },
        { model: withUsage(geminiModel(env, true), onUsage), retries: 2 },
        { model: withUsage(groqModel(env), onUsage), retries: 2 },
      ],
      { ...chain, onFallback, onRetry },
    );
  }
  return withFallback(withUsage(groqModel(env), onUsage), gemini, onFallback);
}
