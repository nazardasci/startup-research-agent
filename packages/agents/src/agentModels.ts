import { APICallError, wrapLanguageModel } from "ai";
import { AgentNameSchema, type AgentName } from "@sra/shared";
import {
  createClaudeModel,
  createGeminiLiteModel,
  createGroqModel,
  DEFAULT_GROQ_MODEL,
  getModel,
  parseDurationMs,
  RATE_LIMIT_RETRIES,
  resolveLlmProvider,
  resolveProvider,
  sleepUnlessAborted,
  withClaudeFallback,
  withFallback,
  withUsage,
  type AgentModel,
  type FallbackListener,
  type ModelEnv,
  type RetryListener,
  type UsageListener,
} from "./models.ts";

// Ajan başına Groq modeli (SRA_AGENT_MODELS). Groq'un ücretsiz katman sınırları
// model başına ayrı (8K TPM, 200K TPD): ajanları farklı modellere dağıtınca
// birbirinin kotasını yemezler.
//
//   SRA_AGENT_MODELS="market=openai/gpt-oss-120b,competitors=openai/gpt-oss-120b,patents=openai/gpt-oss-20b,grants=qwen/qwen3.8-27b"
//
// Değişken yoksa (ya da geçersizse) her şey eskisi gibi: tüm ajanlar getModel("fast").
// Bu, geri dönüş düğmesi: değişkeni silmek yeter.
//
// Ajanın yedek zinciri:
//   1. kendi modeli: 429'da bekle-tekrar dene (withFallback, RATE_LIMIT_RETRIES kez)
//   2. listedeki diğer Groq modelleri, sırayla, beklemeden (429 hemen sonrakine geçer)
//   3. GEMINI_LITE_MODEL
// Her geçiş onFallback ile bildirilir (worker: ajan, hangi modelden hangisine).
// SRA_LLM_PROVIDER=anthropic iken ajan önce Claude'u (SRA_CLAUDE_MODEL_FAST)
// kullanır; Claude hata verirse yukarıdaki zincir yedek olur.
//
// Tempo (withPacing): Groq yanıtlarındaki x-ratelimit-remaining-tokens /
// x-ratelimit-reset-tokens model başına saklanır. Ajanın kendi modelinde kalan
// token PACING_MIN_TOKENS'ın altındaysa istekten önce reset süresi kadar
// (en fazla PACING_MAX_WAIT_MS) beklenir. Yedek modellerde beklenmez.

export type AgentModelMap = Partial<Record<AgentName, string>>;

/**
 * "market=openai/gpt-oss-120b,patents=openai/gpt-oss-20b" -> { market: ..., patents: ... }.
 * Boş/tanımsız -> null. Biçim hatası, bilinmeyen ajan ya da tekrar eden ajan -> hata.
 */
export function parseAgentModels(raw: string | undefined): AgentModelMap | null {
  const text = raw?.trim();
  if (!text) return null;
  const map: AgentModelMap = {};
  for (const part of text.split(",").map((p) => p.trim()).filter(Boolean)) {
    const eq = part.indexOf("=");
    const agent = (eq > 0 ? part.slice(0, eq) : "").trim();
    const model = (eq > 0 ? part.slice(eq + 1) : "").trim();
    if (!agent || !model || /\s/.test(model)) throw new Error(`SRA_AGENT_MODELS: "${part}" ajan=model biçiminde değil`);
    const name = AgentNameSchema.safeParse(agent);
    if (!name.success) {
      throw new Error(`SRA_AGENT_MODELS: bilinmeyen ajan "${agent}" (geçerli: ${AgentNameSchema.options.join(", ")})`);
    }
    if (map[name.data]) throw new Error(`SRA_AGENT_MODELS: "${agent}" iki kez verilmiş`);
    map[name.data] = model;
  }
  return Object.keys(map).length ? map : null;
}

export type AgentModelsSetup = { map: AgentModelMap | null; warning?: string };

/**
 * Ortamdan ajan-model eşlemesini okur. Geçersizse ya da alt ajanlar Gemini'ye
 * ayarlıysa (MODEL_FAST_PROVIDER=google) eşleme kullanılmaz (map: null) ve
 * nedeni warning'de döner; davranış eskisi gibi kalır.
 */
export function agentModelsFromEnv(env: ModelEnv = process.env): AgentModelsSetup {
  let map: AgentModelMap | null;
  try {
    map = parseAgentModels(env.SRA_AGENT_MODELS);
  } catch (error) {
    return { map: null, warning: `${(error as Error).message}; eşleme kullanılmıyor (tüm ajanlar varsayılan modelde)` };
  }
  if (map && resolveProvider("fast", env) !== "groq") {
    return { map: null, warning: "SRA_AGENT_MODELS yok sayıldı: MODEL_FAST_PROVIDER Groq değil" };
  }
  return { map };
}

/** Ajanın birincil modeli (eşzamanlılık anahtarı): eşlemede yoksa GROQ_MODEL */
export function agentModelId(agent: AgentName, map: AgentModelMap, env: ModelEnv = process.env): string {
  return map[agent] ?? (env.GROQ_MODEL?.trim() || DEFAULT_GROQ_MODEL);
}

// ---------- Tempo ----------

export const PACING_MIN_TOKENS = 1500;
export const PACING_MAX_WAIT_MS = 20_000;

/** Model başına son görülen kalan token ve reset zamanı (ms, epoch) */
export type PacingState = Map<string, { remaining: number; resetAt: number }>;

/** Süreç genelinde ortak durum: aynı modeli kullanan tüm ajanlar görür */
export const groqPacing: PacingState = new Map();

type Headers = Record<string, string | undefined> | undefined;

/** Yanıt başlıklarından kalan token ve reset zamanını kaydeder (başlık yoksa dokunmaz) */
export function recordRateLimit(state: PacingState, modelId: string, headers: Headers, now = Date.now()): void {
  const remaining = Number(headers?.["x-ratelimit-remaining-tokens"]);
  const reset = headers?.["x-ratelimit-reset-tokens"];
  if (!Number.isFinite(remaining) || !reset) return;
  const resetMs = parseDurationMs(reset);
  if (resetMs === null) return;
  state.set(modelId, { remaining, resetAt: now + resetMs });
}

/** İstekten önce beklenecek süre (ms): kalan token az ve reset gelmemişse */
export function pacingWaitMs(state: PacingState, modelId: string, now = Date.now(), minTokens = PACING_MIN_TOKENS): number {
  const s = state.get(modelId);
  if (!s || s.remaining >= minTokens || s.resetAt <= now) return 0;
  return Math.min(Math.ceil(s.resetAt - now), PACING_MAX_WAIT_MS);
}

export type PacingOptions = {
  state?: PacingState;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  onWait?: (model: AgentModel, waitMs: number, remaining: number) => void;
};

const logPacing = (model: AgentModel, waitMs: number, remaining: number) =>
  console.warn(`[model] ${model.provider}/${model.modelId} kalan token az (${remaining}), ${Math.round(waitMs / 100) / 10} sn bekleniyor`);

/** Model çağrısından önce kalan token'a göre bekler, sonra başlıkları kaydeder */
export function withPacing(model: AgentModel, options: PacingOptions = {}): AgentModel {
  const state = options.state ?? groqPacing;
  const sleep = options.sleep ?? sleepUnlessAborted;
  const onWait = options.onWait ?? logPacing;
  return wrapLanguageModel({
    model,
    middleware: {
      wrapGenerate: async ({ doGenerate, params }) => {
        const wait = pacingWaitMs(state, model.modelId);
        if (wait > 0) {
          onWait(model, wait, state.get(model.modelId)!.remaining);
          await sleep(wait, params.abortSignal);
          // Beklenen süre içinde pencere sıfırlandı varsayılır; yeni yanıt değeri günceller
          state.delete(model.modelId);
        }
        try {
          const result = await doGenerate();
          recordRateLimit(state, model.modelId, result.response?.headers);
          return result;
        } catch (error) {
          if (APICallError.isInstance(error)) recordRateLimit(state, model.modelId, error.responseHeaders);
          throw error;
        }
      },
    },
  });
}

// ---------- Ajan modeli ----------

export type AgentModelOptions = {
  onFallback?: FallbackListener;
  onUsage?: UsageListener;
  onRetry?: RetryListener;
  pacing?: PacingOptions;
  /** Testte 429 beklemesini atlamak için */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  /** Testte gerçek sağlayıcı yerine sahte model */
  create?: { groq: (modelId: string) => AgentModel; lite: () => AgentModel; claude?: () => AgentModel };
};

/**
 * Ajanın modeli. map null ya da ajan eşlemede yoksa getModel("fast") (eski davranış).
 * Aksi halde: kendi Groq modeli -> diğer Groq modelleri -> GEMINI_LITE_MODEL.
 */
export function getAgentModel(
  agent: AgentName,
  map: AgentModelMap | null,
  env: ModelEnv = process.env,
  options: AgentModelOptions = {},
): AgentModel {
  const own = map?.[agent];
  // getModel Claude seçimini kendisi yapar
  if (!map || !own) return getModel("fast", env, options.onFallback, options.onUsage, options.onRetry);

  const others = [...new Set(Object.values(map))].filter((id): id is string => Boolean(id) && id !== own);
  const fallbackOpts = (retries: number) => ({
    rateLimitRetries: retries,
    ...(options.onRetry ? { onRetry: options.onRetry } : {}),
    ...(options.sleep ? { sleep: options.sleep } : {}),
  });

  const groq = options.create?.groq ?? ((id: string) => createGroqModel(env, id));
  const lite = options.create?.lite ?? (() => createGeminiLiteModel(env));

  // Zincir sondan kurulur: lite <- son Groq <- ... <- kendi modeli
  let chain = withUsage(lite(), options.onUsage);
  for (const id of others.reverse()) {
    chain = withFallback(withUsage(groq(id), options.onUsage), chain, options.onFallback, fallbackOpts(0));
  }
  const primary = withPacing(withUsage(groq(own), options.onUsage), options.pacing);
  const legacy = withFallback(primary, chain, options.onFallback, fallbackOpts(RATE_LIMIT_RETRIES));
  if (resolveLlmProvider(env) !== "anthropic") return legacy;
  const claude = options.create?.claude?.() ?? createClaudeModel("fast", env);
  return withClaudeFallback(withUsage(claude, options.onUsage), legacy, "fast", options.onFallback);
}
