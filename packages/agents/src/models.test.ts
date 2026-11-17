import { test } from "node:test";
import assert from "node:assert/strict";
import { APICallError, generateText } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import {
  DEFAULT_GEMINI_LITE_MODEL,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GROQ_MODEL,
  getModel,
  isApiError,
  isRetryableError,
  resolveProvider,
  retryAfterMs,
  withChain,
  withFallback,
} from "./models.ts";

// Sahte anahtarlar: hiçbir ağ isteği yapılmaz (ÖRNEK DEĞER)
const env = { GOOGLE_GENERATIVE_AI_API_KEY: "test-google", GROQ_API_KEY: "test-groq" };

function apiError(statusCode: number) {
  return new APICallError({
    message: `HTTP ${statusCode}`,
    url: "https://example.test/v1/chat",
    requestBodyValues: {},
    statusCode,
  });
}

function textModel(text: string) {
  return new MockLanguageModelV4({
    modelId: `mock-${text}`,
    doGenerate: async () => ({
      content: [{ type: "text", text }],
      finishReason: { unified: "stop", raw: undefined },
      usage: {
        inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
        outputTokens: { total: 1, text: 1, reasoning: undefined },
      },
      warnings: [],
    }),
  });
}

function failingModel(statusCode: number) {
  return new MockLanguageModelV4({
    doGenerate: async () => {
      throw apiError(statusCode);
    },
  });
}

test("varsayılan: main Gemini, fast Groq", () => {
  assert.equal(resolveProvider("main", {}), "google");
  assert.equal(resolveProvider("fast", {}), "groq");
});

test("ortam değişkeni sağlayıcıyı değiştirir", () => {
  assert.equal(resolveProvider("main", { MODEL_MAIN_PROVIDER: "groq" }), "groq");
  assert.equal(resolveProvider("fast", { MODEL_FAST_PROVIDER: " Google " }), "google");
  assert.throws(() => resolveProvider("main", { MODEL_MAIN_PROVIDER: "openai" }));
});

test("getModel doğru model adını seçer", () => {
  assert.equal(getModel("main", env).modelId, DEFAULT_GEMINI_MODEL);
  assert.equal(getModel("fast", env).modelId, DEFAULT_GROQ_MODEL);
  assert.equal(getModel("main", { ...env, GEMINI_MODEL: "gemini-x" }).modelId, "gemini-x");
  assert.equal(getModel("fast", { ...env, GROQ_MODEL: "groq-x" }).modelId, "groq-x");
});

test("isApiError sadece API çağrısı hatalarını tanır", () => {
  assert.equal(isApiError(apiError(429)), true);
  assert.equal(isApiError(apiError(400)), true);
  assert.equal(isApiError(new Error("429")), false);
});

const silent = () => {};

for (const status of [429, 400, 500]) {
  test(`HTTP ${status} gelince aynı istek yedek modelle (Gemini) tekrarlanır`, async () => {
    const fallback = textModel("gemini");
    let notified = 0;
    const model = withFallback(failingModel(status), fallback, () => notified++);

    const { text } = await generateText({ model, prompt: "Merhaba", maxRetries: 0 });

    assert.equal(text, "gemini");
    assert.equal(fallback.doGenerateCalls.length, 1);
    assert.equal(notified, 1);
  });
}

test("API hatası olmayan hatalar yedeğe düşmez", async () => {
  const fallback = textModel("gemini");
  const broken = new MockLanguageModelV4({
    doGenerate: async () => {
      throw new TypeError("kod hatası");
    },
  });
  const model = withFallback(broken, fallback, silent);

  await assert.rejects(generateText({ model, prompt: "Merhaba", maxRetries: 0 }), /kod hatası/);
  assert.equal(fallback.doGenerateCalls.length, 0);
});

test("hata yoksa yedek model çağrılmaz", async () => {
  const fallback = textModel("gemini");
  const model = withFallback(textModel("groq"), fallback, silent);

  const { text } = await generateText({ model, prompt: "Merhaba", maxRetries: 0 });

  assert.equal(text, "groq");
  assert.equal(fallback.doGenerateCalls.length, 0);
});

// ---------- Yedek zinciri (ana ajan) ----------

function countingModel(id: string, failures: Array<number | "hang">) {
  let calls = 0;
  const model = new MockLanguageModelV4({
    modelId: id,
    doGenerate: async (options) => {
      const failure = failures[calls++];
      if (failure === "hang") {
        await new Promise((_, reject) =>
          options.abortSignal?.addEventListener("abort", () => reject(new Error("aborted"))),
        );
      }
      if (typeof failure === "number") throw apiError(failure);
      return (await textModel(id).doGenerate(options)) as never;
    },
  });
  return { model, calls: () => calls };
}

const noSleep = { sleep: async () => {}, onFallback: () => {} };

test("zincir: 503'te aynı modeli 2 kez yeniden dener, sonra başarır", async () => {
  const flash = countingModel("flash", [503, 503]);
  const lite = countingModel("lite", []);
  const retries: number[] = [];
  const model = withChain(
    [
      { model: flash.model, retries: 2 },
      { model: lite.model, retries: 2 },
    ],
    { ...noSleep, onRetry: (_e, _m, attempt) => retries.push(attempt) },
  );
  const { text } = await generateText({ model, prompt: "x", maxRetries: 0 });
  assert.equal(text, "flash");
  assert.equal(flash.calls(), 3);
  assert.equal(lite.calls(), 0);
  assert.deepEqual(retries, [1, 2]);
});

test("zincir: flash tükenince lite, o da tükenince Groq; sonraki çağrı Groq'tan başlar", async () => {
  const flash = countingModel("flash", [503, 429, 503]);
  const lite = countingModel("lite", [503, 503, 503]);
  const groq = countingModel("groq", []);
  const switches: string[] = [];
  const model = withChain(
    [
      { model: flash.model, retries: 2 },
      { model: lite.model, retries: 2 },
      { model: groq.model, retries: 2 },
    ],
    { sleep: async () => {}, onFallback: (_e, from, to) => switches.push(`${from.modelId}>${to.modelId}`) },
  );
  assert.equal((await generateText({ model, prompt: "x", maxRetries: 0 })).text, "groq");
  assert.deepEqual(switches, ["flash>lite", "lite>groq"]);
  assert.equal((await generateText({ model, prompt: "y", maxRetries: 0 })).text, "groq");
  assert.equal(flash.calls(), 3);
});

test("zincir: yeniden denenemeyen API hatasında (400) beklemeden sonraki modele geçer", async () => {
  const flash = countingModel("flash", [400]);
  const lite = countingModel("lite", []);
  const model = withChain(
    [
      { model: flash.model, retries: 2 },
      { model: lite.model, retries: 2 },
    ],
    noSleep,
  );
  assert.equal((await generateText({ model, prompt: "x", maxRetries: 0 })).text, "lite");
  assert.equal(flash.calls(), 1);
});

test("zincir: deneme zaman aşımı yeniden denenir ve yedeğe geçer", async () => {
  const flash = countingModel("flash", ["hang", "hang"]);
  const lite = countingModel("lite", []);
  const model = withChain(
    [
      { model: flash.model, retries: 1 },
      { model: lite.model, retries: 0 },
    ],
    { ...noSleep, attemptTimeoutMs: 20 },
  );
  assert.equal((await generateText({ model, prompt: "x", maxRetries: 0 })).text, "lite");
  assert.equal(flash.calls(), 2);
});

test("zincir: hepsi başarısızsa son hata fırlatılır", async () => {
  const model = withChain(
    [
      { model: countingModel("a", [503]).model, retries: 0 },
      { model: countingModel("b", [429]).model, retries: 0 },
    ],
    noSleep,
  );
  await assert.rejects(generateText({ model, prompt: "x", maxRetries: 0 }), (e: unknown) => isRetryableError(e));
});

test("retry-after başlığı beklemeyi uzatır (üst sınırlı)", () => {
  const withHeader = (v: string) =>
    new APICallError({ message: "429", url: "u", requestBodyValues: {}, statusCode: 429, responseHeaders: { "retry-after": v } });
  assert.equal(retryAfterMs(withHeader("7")), 7000);
  assert.equal(retryAfterMs(withHeader("999")), 60_000);
  assert.equal(retryAfterMs(apiError(429)), null);
});

test("getModel main: zincirin ilk modeli Gemini Flash; lite adı ortamdan", () => {
  assert.equal(getModel("main", env).modelId, DEFAULT_GEMINI_MODEL);
  assert.equal(DEFAULT_GEMINI_LITE_MODEL, "gemini-3.1-flash-lite");
});
