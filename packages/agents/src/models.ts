import { createAnthropic } from "@ai-sdk/anthropic";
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
// otomatik olarak Gemini ile tekrarlanır (withFallback). 429'da önce beklenir:
// Groq'un "try again in 15.5s" süresi (yoksa 10 sn, en fazla 20 sn) kadar
// bekleyip aynı Groq modeli 2 kez daha denenir; olmazsa yedeğe geçilir.
// Alt ajanların (fast) yedeği GEMINI_LITE_MODEL'dir: Flash'ın ücretsiz katmanı
// (dakikada 5 istek) ana ajana kalsın.
//
// Ana ajan (main, Gemini) bir yedek zinciriyle çalışır (withChain):
//   1. GEMINI_MODEL (gemini-3.5-flash): 503/429/zaman aşımında 2 kez kısa
//      bekleyip yeniden denenir,
//   2. olmazsa GEMINI_LITE_MODEL (gemini-3.1-flash-lite), aynı kuralla,
//   3. o da olmazsa Groq (GROQ_MODEL, openai/gpt-oss-120b).
// Zincir son başarılı modeli hatırlar: aynı işteki sonraki çağrılar oradan başlar.
//
// Claude (SRA_LLM_PROVIDER=anthropic, ayrıntı: docs/claude-api.md):
//   getModel("fast") -> SRA_CLAUDE_MODEL_FAST (varsayılan claude-haiku-5-5)
//   getModel("main") -> SRA_CLAUDE_MODEL_MAIN (varsayılan claude-sonnet-5-5)
// Claude bir API hatası verirse (kredi bitti, aylık limit, 429, 5xx...) aynı
// istek yukarıdaki eski (legacy) modelle/zincirle tekrarlanır ve loglanır
// (withClaudeFallback). Kalıcı hatada (kredi/limit/anahtar) o model nesnesi
// (bir iş adımı) Claude'u bir daha denemez. ANTHROPIC_API_KEY yoksa anthropic
// seçili olsa bile legacy kullanılır (bir kez uyarılır).
// Claude SADECE izinli hesaplar içindir (SRA_CLAUDE_USER_IDS): model ortamı
// selectLlmForUser(userId, env) ile alınmadıysa her zaman legacy kullanılır.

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

/**
 * Kullanıcı beklerken yapılan çağrılar (belge özeti, ön eleme) için düşük akıl
 * yürütme. Gemini 3'te thinkingLevel verilmezse model yüksek düşünür; kısa
 * çıkarma/puanlama işlerinde bu çağrı başına ~45-60 sn demekti.
 */
export const LOW_REASONING = {
  anthropic: { effort: "low" },
  groq: { reasoningEffort: "low" },
  google: { thinkingConfig: { thinkingLevel: "low" } },
} as const;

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

// ---------- Sağlayıcı seçimi: Claude ya da eski zincir ----------

export type LlmProvider = "anthropic" | "legacy";

// Varsayılan Claude modelleri (fiyatlar: cost.ts; gerekçe: docs/claude-api.md)
export const DEFAULT_CLAUDE_MODEL_FAST = "claude-haiku-5-5";
export const DEFAULT_CLAUDE_MODEL_MAIN = "claude-sonnet-5-5";

/**
 * Claude'a gönderilen varsayılan efor (çağıran providerOptions.anthropic.effort
 * verdiyse o kullanılır). Haiku 5.5'in API varsayılanı "medium", Sonnet 5.5'inki
 * "high"; alt ajanlar kısa işler yaptığı için "low", rapor yazımı "medium".
 */
export const CLAUDE_DEFAULT_EFFORT: Record<ModelRole, "low" | "medium"> = { fast: "low", main: "medium" };
/**
 * Claude'da düşünme (thinking) çıktı token sınırına dahildir ve kapatılamaz
 * (Sonnet 5.5). Çok düşük maxOutputTokens (ör. 400) yanıtı yarıda keser; Claude'a
 * giden istekte sınır en az bu kadar olur. Kullanılmayan sınır ücretlendirilmez.
 */
export const CLAUDE_MIN_OUTPUT_TOKENS = 4_000;

const warned = new Set<string>();
/** Testler için: "bir kez uyar" durumunu sıfırlar */
export function resetLlmProviderWarnings(): void {
  warned.clear();
}
function warnOnce(key: string, message: string, warn: (message: string) => void) {
  if (warned.has(key)) return;
  warned.add(key);
  warn(message);
}

/**
 * SRA_LLM_PROVIDER: "anthropic" | "legacy" (varsayılan legacy). anthropic seçili
 * ama ANTHROPIC_API_KEY yoksa legacy döner ve bir kez uyarır. Anahtarın kendisi
 * hiçbir zaman loglanmaz; sadece var/yok bakılır.
 */
export function resolveLlmProvider(env: ModelEnv = process.env, warn: (message: string) => void = console.warn): LlmProvider {
  const raw = env.SRA_LLM_PROVIDER?.trim().toLowerCase();
  if (!raw || raw === "legacy") return "legacy";
  if (raw !== "anthropic") {
    warnOnce(`invalid:${raw}`, `[model] SRA_LLM_PROVIDER "anthropic" ya da "legacy" olmalı (verilen: "${raw}"); legacy kullanılıyor`, warn);
    return "legacy";
  }
  if (!env.ANTHROPIC_API_KEY?.trim()) {
    warnOnce("no-key", "[model] SRA_LLM_PROVIDER=anthropic ama ANTHROPIC_API_KEY tanımlı değil; legacy (Gemini/Groq) kullanılıyor", warn);
    return "legacy";
  }
  // Kullanıcı izni: ortam selectLlmForUser'dan gelmediyse Claude yok
  if (env[CLAUDE_USER_APPROVED_ENV] !== "1") return "legacy";
  return "anthropic";
}

// ---------- İzinli hesaplar (SRA_CLAUDE_USER_IDS) ----------

/**
 * Kod içi işaret: selectLlmForUser kullanıcıyı izinli bulduğunda döndürdüğü
 * ortama yazar. Dağıtımda ayarlanmaz; gelen ortamdaki değer her zaman silinir.
 */
export const CLAUDE_USER_APPROVED_ENV = "SRA_INTERNAL_CLAUDE_USER_APPROVED";

/** SRA_CLAUDE_USER_IDS: virgülle ayrılmış kullanıcı id'leri. Boş/yoksa boş küme (kimse). */
export function claudeUserIds(env: ModelEnv = process.env): Set<string> {
  return new Set(
    (env.SRA_CLAUDE_USER_IDS ?? "")
      .split(",")
      .map((id) => id.trim().toLowerCase())
      .filter(Boolean),
  );
}

/** Loglarda kullanıcı id'sinin sadece ilk 8 karakteri */
export const shortUserId = (userId: string | null | undefined): string => (userId ? userId.trim().slice(0, 8) : "-");

/**
 * allowed_user: SRA_CLAUDE_USER_IDS listesinde; allowed_org: kurumu claude_enabled;
 * not_allowed: ikisi de değil (id yoksa no_user); legacy_selected / no_key: Claude kapalı.
 */
export type LlmSelectionReason = "allowed_user" | "allowed_org" | "not_allowed" | "no_user" | "legacy_selected" | "no_key";
export type LlmSelection = { provider: LlmProvider; reason: LlmSelectionReason; env: ModelEnv };

/** Kullanıcının kurumu Claude'a izinli mi (organizations.claude_enabled; kurumsuzsa false) */
export type LlmUserContext = { orgClaudeEnabled?: boolean };

/**
 * Kullanıcının sağlayıcısı: SRA_LLM_PROVIDER=anthropic, anahtar var ve kullanıcı
 * SRA_CLAUDE_USER_IDS listesindeyse YA DA kurumu claude_enabled ise Claude; aksi halde
 * legacy. Dönen env getModel / getTaskModel'e verilir (izin işareti sadece izinliyse içinde).
 */
export function selectLlmForUser(
  userId: string | null | undefined,
  env: ModelEnv = process.env,
  context: LlmUserContext = {},
): LlmSelection {
  const { [CLAUDE_USER_APPROVED_ENV]: _ignored, ...base } = env;
  const legacy = (reason: LlmSelectionReason): LlmSelection => ({ provider: "legacy", reason, env: base });
  const setting = base.SRA_LLM_PROVIDER?.trim().toLowerCase();
  if (setting !== "anthropic") return legacy("legacy_selected");
  if (!base.ANTHROPIC_API_KEY?.trim()) {
    resolveLlmProvider(base); // bir kez uyarır
    return legacy("no_key");
  }
  if (!userId?.trim()) return legacy("no_user");
  const approved = (reason: LlmSelectionReason): LlmSelection => ({
    provider: "anthropic",
    reason,
    env: { ...base, [CLAUDE_USER_APPROVED_ENV]: "1" },
  });
  if (claudeUserIds(base).has(userId.trim().toLowerCase())) return approved("allowed_user");
  if (context.orgClaudeEnabled === true) return approved("allowed_org");
  return legacy("not_allowed");
}

/** Rolün Claude model adı (SRA_CLAUDE_MODEL_FAST / SRA_CLAUDE_MODEL_MAIN ya da varsayılan) */
export function claudeModelId(role: ModelRole, env: ModelEnv = process.env): string {
  const raw = role === "fast" ? env.SRA_CLAUDE_MODEL_FAST : env.SRA_CLAUDE_MODEL_MAIN;
  return raw?.trim() || (role === "fast" ? DEFAULT_CLAUDE_MODEL_FAST : DEFAULT_CLAUDE_MODEL_MAIN);
}

/** Rolün Claude modeli (anahtar sadece ortamdan; loglanmaz) */
export function createClaudeModel(role: ModelRole, env: ModelEnv = process.env): AgentModel {
  const anthropic = createAnthropic({ apiKey: env.ANTHROPIC_API_KEY });
  return anthropic(claudeModelId(role, env)) as unknown as AgentModel;
}

/** Claude isteğine varsayılan efor ve en düşük çıktı sınırı (çağıranın açık ayarı korunur) */
export function claudeCallOptions(params: LanguageModelV4CallOptions, role: ModelRole): LanguageModelV4CallOptions {
  const anthropic = (params.providerOptions?.anthropic ?? {}) as Record<string, unknown>;
  const maxOutputTokens =
    params.maxOutputTokens === undefined ? undefined : Math.max(params.maxOutputTokens, CLAUDE_MIN_OUTPUT_TOKENS);
  return {
    ...params,
    maxOutputTokens,
    providerOptions: {
      ...params.providerOptions,
      anthropic: { ...anthropic, effort: (anthropic.effort as string | undefined) ?? CLAUDE_DEFAULT_EFFORT[role] },
    } as LanguageModelV4CallOptions["providerOptions"],
  };
}

/**
 * Kalıcı Claude hatası: aynı işte tekrar denemeye değmez (anahtar geçersiz/yetkisiz,
 * kredi bitti, harcama/kullanım limiti, uzun hız sınırı). Geçici olanlar (kısa 429,
 * 5xx, 529 overloaded, bağlantı) her çağrıda yeniden denenir.
 */
export function isPersistentClaudeError(error: unknown): boolean {
  if (!APICallError.isInstance(error)) return false;
  const status = error.statusCode;
  if (status === 401 || status === 402 || status === 403) return true;
  const text = `${error.message} ${error.responseBody ?? ""}`;
  if (status === 400 && /credit balance|usage limit|spend(?:ing)? limit|billing/i.test(text)) return true;
  return isLongRateLimit(error);
}

/**
 * Önce Claude; API hatasında aynı istek legacy modele (rolün eski zinciri) gider
 * ve onFallback ile loglanır. Kalıcı hatadan sonra bu model nesnesi Claude'u atlar.
 * Claude'a giden istek claudeCallOptions ile ayarlanır; legacy'ye çağıranın
 * parametreleri aynen gider. API hatası olmayanlar (iptal, kod hatası) fırlatılır.
 */
export function withClaudeFallback(
  claude: AgentModel,
  legacy: AgentModel,
  role: ModelRole,
  onFallback: FallbackListener = logFallback,
): AgentModel {
  let skipClaude = false;

  async function run<T>(first: () => PromiseLike<T>, backup: () => PromiseLike<T>): Promise<T> {
    if (skipClaude) return backup();
    try {
      return await first();
    } catch (error) {
      if (!isApiError(error)) throw error;
      if (isPersistentClaudeError(error)) skipClaude = true;
      onFallback(error, claude, legacy);
      return backup();
    }
  }

  const middleware: LanguageModelMiddleware = {
    wrapGenerate: ({ params }) =>
      run(() => claude.doGenerate(claudeCallOptions(params, role)), () => legacy.doGenerate(params)),
    wrapStream: ({ params }) =>
      run(() => claude.doStream(claudeCallOptions(params, role)), () => legacy.doStream(params)),
  };
  return wrapLanguageModel({ model: claude, middleware });
}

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

function groqModel(env: ModelEnv, modelId?: string) {
  const groq = createGroq({ apiKey: env.GROQ_API_KEY });
  return groq(modelId ?? (env.GROQ_MODEL?.trim() || DEFAULT_GROQ_MODEL));
}

/** Belirli bir Groq modeli (ajan başına model: agentModels.ts) */
export function createGroqModel(env: ModelEnv, modelId: string): AgentModel {
  return groqModel(env, modelId);
}

/** GEMINI_LITE_MODEL (alt ajanların son yedeği) */
export function createGeminiLiteModel(env: ModelEnv): AgentModel {
  return geminiModel(env, true);
}

/** Model katmanında kullanılan dil modeli tipi. */
export type AgentModel = ReturnType<typeof geminiModel>;
/** Model çağrısının parametreleri (doGenerate / doStream) */
type LanguageModelV4CallOptions = Parameters<AgentModel["doGenerate"]>[0];

/** Hata bir API çağrısı hatası mı (HTTP yanıtı ya da bağlantı hatası)? */
export function isApiError(error: unknown): boolean {
  return APICallError.isInstance(error);
}

// ---------- Hız sınırı (429) beklemesi ----------

/** 429'da aynı modelle en fazla kaç kez daha denenir */
export const RATE_LIMIT_RETRIES = 2;
/** Hata mesajında süre yoksa bekleme */
export const RATE_LIMIT_DEFAULT_WAIT_MS = 10_000;
/** Tek beklemenin üst sınırı */
export const RATE_LIMIT_MAX_WAIT_MS = 20_000;
/** İstenen süre bundan uzunsa (ör. günlük kota: "try again in 1h2m") beklemeye değmez, hemen yedeğe geçilir */
export const RATE_LIMIT_SKIP_AFTER_MS = 60_000;

const DURATION_UNITS_MS: Record<string, number> = { ms: 1, s: 1000, m: 60_000, h: 3_600_000 };

/** "15.5s", "1m2.5s", "450ms" gibi süreleri ms'ye çevirir; tanınmazsa null */
export function parseDurationMs(text: string): number | null {
  const parts = [...text.matchAll(/(\d+(?:\.\d+)?)(ms|h|m|s)/g)];
  if (!parts.length) return null;
  return parts.reduce((total, [, n, unit]) => total + Number(n) * DURATION_UNITS_MS[unit], 0);
}

/**
 * 429 hatası için beklenecek süre (ms): hata metnindeki "try again in Xs",
 * yoksa retry-after başlığı, o da yoksa RATE_LIMIT_DEFAULT_WAIT_MS; en fazla
 * RATE_LIMIT_MAX_WAIT_MS. 429 değilse ya da istenen süre RATE_LIMIT_SKIP_AFTER_MS'den
 * uzunsa null (beklemeden yedeğe geç).
 */
export function rateLimitWaitMs(error: unknown): number | null {
  if (!APICallError.isInstance(error) || error.statusCode !== 429) return null;
  const text = `${error.message} ${error.responseBody ?? ""}`;
  const match = text.match(/try again in\s+((?:\d+(?:\.\d+)?(?:ms|h|m|s))+)/i);
  const header = Number(error.responseHeaders?.["retry-after"]);
  const requested = match
    ? parseDurationMs(match[1])
    : Number.isFinite(header) && header >= 0
      ? header * 1000
      : null;
  if (requested === null) return RATE_LIMIT_DEFAULT_WAIT_MS;
  if (requested > RATE_LIMIT_SKIP_AFTER_MS) return null;
  return Math.min(Math.ceil(requested), RATE_LIMIT_MAX_WAIT_MS);
}

/** İş iptal edilirse beklemeyi keser */
export function sleepUnlessAborted(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(signal.reason);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal!.reason);
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

const logRetry: RetryListener = (error, model, attempt, delayMs) => {
  console.warn(
    `[model] ${model.provider}/${model.modelId} hız sınırı, ${Math.round(delayMs / 100) / 10} sn sonra tekrar (${attempt}/${RATE_LIMIT_RETRIES}):`,
    JSON.stringify(describeError(error)),
  );
};

/** Yedeğe geçerken çağrılır; varsayılan: anahtarsız, kısaltılmış uyarı logu. */
export type FallbackListener = (error: unknown, primary: AgentModel, fallback: AgentModel) => void;

const logFallback: FallbackListener = (error, primary, fallback) => {
  console.warn(
    `[model] ${primary.provider}/${primary.modelId} hata verdi, ${fallback.provider}/${fallback.modelId} ile tekrar deneniyor:`,
    JSON.stringify(describeError(error)),
  );
};

export type FallbackOptions = {
  /** 429'da aynı modelle yeniden denemeden önce (loglamak için) */
  onRetry?: RetryListener;
  /** 429'da en fazla kaç kez daha denenir (varsayılan RATE_LIMIT_RETRIES) */
  rateLimitRetries?: number;
  /** Testte beklemeyi atlamak için */
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
};

/**
 * primary bir API hatası verirse aynı isteği (aynı parametrelerle) fallback
 * modeline gönderen sarmalayıcı. 429'da önce rateLimitWaitMs kadar bekleyip
 * primary en fazla rateLimitRetries kez daha denenir. API hatası olmayanlar
 * (ör. kod hatası, iş iptali) olduğu gibi fırlatılır.
 */
export function withFallback(
  primary: AgentModel,
  fallback: AgentModel,
  onFallback: FallbackListener = logFallback,
  options: FallbackOptions = {},
): AgentModel {
  const retries = options.rateLimitRetries ?? RATE_LIMIT_RETRIES;
  const sleep = options.sleep ?? sleepUnlessAborted;
  const onRetry = options.onRetry ?? logRetry;

  async function run<T>(signal: AbortSignal | undefined, first: () => PromiseLike<T>, retry: () => PromiseLike<T>, backup: () => PromiseLike<T>): Promise<T> {
    let call = first;
    for (let n = 0; ; n++) {
      try {
        return await call();
      } catch (error) {
        if (!isApiError(error)) throw error;
        const wait = n < retries ? rateLimitWaitMs(error) : null;
        if (wait === null) {
          onFallback(error, primary, fallback);
          return backup();
        }
        onRetry(error, primary, n + 1, wait);
        await sleep(wait, signal);
        call = retry;
      }
    }
  }

  const middleware: LanguageModelMiddleware = {
    wrapGenerate: ({ doGenerate, params }) =>
      run(params.abortSignal, doGenerate, () => primary.doGenerate(params), () => fallback.doGenerate(params)),
    wrapStream: ({ doStream, params }) =>
      run(params.abortSignal, doStream, () => primary.doStream(params), () => fallback.doStream(params)),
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

/**
 * 429 ama beklemeye değmez: günlük kota doldu ("per day" / PerDay) ya da istenen
 * bekleme RATE_LIMIT_SKIP_AFTER_MS'den uzun (Gemini: "Please retry in 13h5m55s").
 * Zincir bu durumda aynı modeli yeniden denemez, hemen sonraki modele geçer
 * (eskiden 5 + 15 sn boşa beklenirdi).
 */
export function isLongRateLimit(error: unknown): boolean {
  if (!APICallError.isInstance(error) || error.statusCode !== 429) return false;
  const text = `${error.message} ${error.responseBody ?? ""}`;
  if (/per ?day/i.test(text)) return true;
  const match = text.match(/(?:try again|retry) in\s+((?:\d+(?:\.\d+)?(?:ms|h|m|s))+)/i);
  const requested = match ? parseDurationMs(match[1]) : null;
  return requested !== null && requested > RATE_LIMIT_SKIP_AFTER_MS;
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
          if (!isRetryableError(error) || isLongRateLimit(error) || n === step.retries) break;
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
 *   - SRA_LLM_PROVIDER=anthropic (ve anahtar varsa): rolün Claude modeli; API
 *     hatasında aşağıdaki eski model/zincir (withClaudeFallback)
 *   - main + Gemini: yedek zinciri flash -> flash-lite -> Groq (withChain)
 *   - Groq seçiliyse: 429'da bekleyip Groq'u 2 kez daha dener, API hatasında
 *     Gemini'ye düşer (withFallback). Yedek: fast -> GEMINI_LITE_MODEL, main -> GEMINI_MODEL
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
  /**
   * Zincir ayarı (ör. kullanıcı beklerken kısa deneme süresi).
   * liteFirst: main zinciri GEMINI_LITE_MODEL ile başlar (lite -> flash -> Groq).
   * Basit çıkarma işleri için: Flash'ın dakikalık ücretsiz kotası (5 istek)
   * aynı anda çalışan diğer çağrıya kalsın.
   */
  chain: Pick<ChainOptions, "attemptTimeoutMs" | "delaysMs"> & {
    liteFirst?: boolean;
    /** Claude seçiliyken kullanılacak rol (verilmezse role). Bkz. MODEL_TASKS */
    claudeRole?: ModelRole;
  } = {},
): AgentModel {
  const { claudeRole = role, ...legacyChain } = chain;
  const legacy = legacyModel(role, env, onFallback, onUsage, onRetry, legacyChain);
  if (resolveLlmProvider(env) !== "anthropic") return legacy;
  return withClaudeFallback(withUsage(createClaudeModel(claudeRole, env), onUsage), legacy, claudeRole, onFallback);
}

// ---------- Görev -> model rolü ----------

export type ModelTask =
  | "scan"
  | "lead"
  | "define"
  | "plausibility"
  | "document_summary"
  | "prescreen"
  | "translation"
  | "preliminary"
  | "full_report"
  | "plan"
  | "strategy";

/**
 * Her adımın modeli. claude: SRA_LLM_PROVIDER=anthropic iken rol (fast = Haiku,
 * main = Sonnet; MAIN sadece ana ajan: ön rapor ve detaylı rapor bölümleri).
 * legacy: eski zincirdeki rol (değişmedi; belge özeti, ön eleme ve çeviri
 * Gemini zincirinde kalır, Claude hata verirse de oraya düşer).
 */
export const MODEL_TASKS: Record<ModelTask, { claude: ModelRole; legacy: ModelRole }> = {
  scan: { claude: "fast", legacy: "fast" },
  // Lead ajanı: tarama/derin ajanlarını sıralar ve odak verir (kısa araç döngüsü)
  lead: { claude: "fast", legacy: "fast" },
  define: { claude: "fast", legacy: "fast" },
  plausibility: { claude: "fast", legacy: "fast" },
  document_summary: { claude: "fast", legacy: "main" },
  prescreen: { claude: "fast", legacy: "main" },
  translation: { claude: "fast", legacy: "main" },
  preliminary: { claude: "main", legacy: "main" },
  full_report: { claude: "main", legacy: "main" },
  plan: { claude: "main", legacy: "main" },
  strategy: { claude: "main", legacy: "main" },
};

export type ModelListeners = { onFallback?: FallbackListener; onUsage?: UsageListener; onRetry?: RetryListener };

/** Adımın modeli (MODEL_TASKS): getModel'i doğru Claude ve legacy rolüyle çağırır */
export function getTaskModel(
  task: ModelTask,
  env: ModelEnv = process.env,
  listeners: ModelListeners = {},
  chain: Pick<ChainOptions, "attemptTimeoutMs" | "delaysMs"> & { liteFirst?: boolean } = {},
): AgentModel {
  const roles = MODEL_TASKS[task];
  return getModel(roles.legacy, env, listeners.onFallback ?? logFallback, listeners.onUsage, listeners.onRetry, {
    ...chain,
    claudeRole: roles.claude,
  });
}

/** Eski (Gemini/Groq) model ya da zincir: SRA_LLM_PROVIDER=legacy ya da Claude'un yedeği */
function legacyModel(
  role: ModelRole,
  env: ModelEnv,
  onFallback: FallbackListener,
  onUsage: UsageListener | undefined,
  onRetry: RetryListener | undefined,
  chain: Pick<ChainOptions, "attemptTimeoutMs" | "delaysMs"> & { liteFirst?: boolean },
): AgentModel {
  const gemini = withUsage(geminiModel(env), onUsage);
  if (resolveProvider(role, env) === "google") {
    if (role !== "main") return gemini;
    const { liteFirst, ...chainOptions } = chain;
    const lite = withUsage(geminiModel(env, true), onUsage);
    const [first, second] = liteFirst ? [lite, gemini] : [gemini, lite];
    return withChain(
      [
        { model: first, retries: 2 },
        { model: second, retries: 2 },
        { model: withUsage(groqModel(env), onUsage), retries: 2 },
      ],
      { ...chainOptions, onFallback, onRetry },
    );
  }
  // Alt ajanlar Flash'ı değil Lite'ı yedek alır: Flash'ın ücretsiz kotası ana ajana kalsın
  const backup = role === "fast" ? withUsage(geminiModel(env, true), onUsage) : gemini;
  return withFallback(withUsage(groqModel(env), onUsage), backup, onFallback, onRetry ? { onRetry } : {});
}
