import { test } from "node:test";
import assert from "node:assert/strict";
import { APICallError, generateText } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GROQ_MODEL,
  getModel,
  isRateLimitError,
  resolveProvider,
  withRateLimitFallback,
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

test("isRateLimitError sadece 429'u tanır", () => {
  assert.equal(isRateLimitError(apiError(429)), true);
  assert.equal(isRateLimitError(apiError(500)), false);
  assert.equal(isRateLimitError(new Error("429")), false);
});

test("429 gelince aynı istek yedek modelle tekrarlanır", async () => {
  const fallback = textModel("gemini");
  const model = withRateLimitFallback(failingModel(429), fallback);

  const { text } = await generateText({ model, prompt: "Merhaba", maxRetries: 0 });

  assert.equal(text, "gemini");
  assert.equal(fallback.doGenerateCalls.length, 1);
});

test("429 dışındaki hatalar yedeğe düşmez", async () => {
  const fallback = textModel("gemini");
  const model = withRateLimitFallback(failingModel(500), fallback);

  await assert.rejects(generateText({ model, prompt: "Merhaba", maxRetries: 0 }));
  assert.equal(fallback.doGenerateCalls.length, 0);
});

test("hata yoksa yedek model çağrılmaz", async () => {
  const fallback = textModel("gemini");
  const model = withRateLimitFallback(textModel("groq"), fallback);

  const { text } = await generateText({ model, prompt: "Merhaba", maxRetries: 0 });

  assert.equal(text, "groq");
  assert.equal(fallback.doGenerateCalls.length, 0);
});
