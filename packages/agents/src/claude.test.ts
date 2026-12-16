import { test } from "node:test";
import assert from "node:assert/strict";
import { APICallError, generateText } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { getAgentModel } from "./agentModels.ts";
import { estimateCostUsd, ratesFor } from "./cost.ts";
import {
  CLAUDE_MIN_OUTPUT_TOKENS,
  claudeCallOptions,
  claudeModelId,
  DEFAULT_CLAUDE_MODEL_FAST,
  DEFAULT_CLAUDE_MODEL_MAIN,
  DEFAULT_GEMINI_MODEL,
  DEFAULT_GROQ_MODEL,
  getModel,
  isPersistentClaudeError,
  resetLlmProviderWarnings,
  resolveLlmProvider,
  withClaudeFallback,
  type AgentModel,
  type UsageRecord,
} from "./models.ts";

// Claude sağlayıcı seçimi, yedeğe düşme ve maliyet. Hiçbir ağ isteği yapılmaz:
// anahtarlar ÖRNEK DEĞERDİR, modeller sahtedir (MockLanguageModelV4).

const legacyEnv = { GOOGLE_GENERATIVE_AI_API_KEY: "test-google", GROQ_API_KEY: "test-groq" };
const claudeEnv = { ...legacyEnv, SRA_LLM_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "test-anthropic" };

function apiError(statusCode: number, body = "") {
  return new APICallError({
    message: `HTTP ${statusCode}`,
    url: "https://example.test/v1/messages",
    requestBodyValues: {},
    statusCode,
    responseBody: body,
  });
}

type Call = Parameters<AgentModel["doGenerate"]>[0];

function textModel(text: string, calls: Call[] = []) {
  return new MockLanguageModelV4({
    provider: "mock",
    modelId: `mock-${text}`,
    doGenerate: async (options) => {
      calls.push(options);
      return {
        content: [{ type: "text", text }],
        finishReason: { unified: "stop", raw: undefined },
        usage: {
          inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
          outputTokens: { total: 1, text: 1, reasoning: undefined },
        },
        warnings: [],
      };
    },
  }) as unknown as AgentModel;
}

function failingModel(error: unknown, calls: Call[] = []) {
  return new MockLanguageModelV4({
    provider: "anthropic.messages",
    modelId: "claude-mock",
    doGenerate: async (options) => {
      calls.push(options);
      throw error;
    },
  }) as unknown as AgentModel;
}

const ask = (model: AgentModel) => generateText({ model, prompt: "örnek", maxRetries: 0, maxOutputTokens: 400 });

test("sağlayıcı seçimi: varsayılan legacy; anthropic sadece anahtar varsa", () => {
  resetLlmProviderWarnings();
  assert.equal(resolveLlmProvider({}), "legacy");
  assert.equal(resolveLlmProvider({ SRA_LLM_PROVIDER: "legacy", ANTHROPIC_API_KEY: "x" }), "legacy");
  assert.equal(resolveLlmProvider({ SRA_LLM_PROVIDER: " Anthropic ", ANTHROPIC_API_KEY: "x" }), "anthropic");
  const warnings: string[] = [];
  assert.equal(resolveLlmProvider({ SRA_LLM_PROVIDER: "openai" }, (m) => void warnings.push(m)), "legacy");
  assert.equal(warnings.length, 1);
});

test("anahtar yokken anthropic seçili olsa bile legacy; uyarı bir kez ve anahtarsız", () => {
  resetLlmProviderWarnings();
  const warnings: string[] = [];
  const warn = (m: string) => void warnings.push(m);
  const env = { SRA_LLM_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "  " };
  assert.equal(resolveLlmProvider(env, warn), "legacy");
  assert.equal(resolveLlmProvider(env, warn), "legacy");
  assert.equal(warnings.length, 1);
  assert.match(warnings[0], /ANTHROPIC_API_KEY tanımlı değil/);
  // getModel de legacy modeli döner
  resetLlmProviderWarnings();
  const original = console.warn;
  console.warn = () => {};
  try {
    assert.equal(getModel("main", { ...legacyEnv, SRA_LLM_PROVIDER: "anthropic" }).modelId, DEFAULT_GEMINI_MODEL);
    assert.equal(getModel("fast", { ...legacyEnv, SRA_LLM_PROVIDER: "anthropic" }).modelId, DEFAULT_GROQ_MODEL);
  } finally {
    console.warn = original;
  }
});

test("model seçimi: rol başına Claude modeli, ortam değişkeniyle değişir", () => {
  assert.equal(claudeModelId("fast", {}), DEFAULT_CLAUDE_MODEL_FAST);
  assert.equal(claudeModelId("main", {}), DEFAULT_CLAUDE_MODEL_MAIN);
  assert.equal(claudeModelId("fast", { SRA_CLAUDE_MODEL_FAST: "claude-x" }), "claude-x");
  assert.equal(claudeModelId("main", { SRA_CLAUDE_MODEL_MAIN: " claude-y " }), "claude-y");
  const fast = getModel("fast", claudeEnv);
  assert.equal(fast.modelId, "claude-haiku-5-5");
  assert.match(fast.provider, /^anthropic/);
  assert.equal(getModel("main", { ...claudeEnv, SRA_CLAUDE_MODEL_MAIN: "claude-opus-5-5" }).modelId, "claude-opus-5-5");
  // Legacy seçiliyken hiçbir şey değişmez
  assert.equal(getModel("main", legacyEnv).modelId, DEFAULT_GEMINI_MODEL);
});

test("Claude isteği: varsayılan efor ve en düşük çıktı sınırı; çağıranın eforu korunur", () => {
  const base = { prompt: [], maxOutputTokens: 400 } as unknown as Call;
  const fast = claudeCallOptions(base, "fast");
  assert.equal(fast.maxOutputTokens, CLAUDE_MIN_OUTPUT_TOKENS);
  assert.deepEqual(fast.providerOptions?.anthropic, { effort: "low" });
  assert.deepEqual(claudeCallOptions(base, "main").providerOptions?.anthropic, { effort: "medium" });
  const own = claudeCallOptions(
    { ...base, maxOutputTokens: 20_000, providerOptions: { anthropic: { effort: "high" }, groq: { reasoningEffort: "low" } } },
    "fast",
  );
  assert.equal(own.maxOutputTokens, 20_000);
  assert.deepEqual(own.providerOptions?.anthropic, { effort: "high" });
  assert.deepEqual(own.providerOptions?.groq, { reasoningEffort: "low" });
});

test("Claude hatasında yedeğe düşer ve loglanır; legacy'ye çağıranın parametreleri gider", async () => {
  for (const error of [apiError(429), apiError(500), apiError(529)]) {
    const claudeCalls: Call[] = [];
    const legacyCalls: Call[] = [];
    const fallbacks: string[] = [];
    const model = withClaudeFallback(failingModel(error, claudeCalls), textModel("legacy", legacyCalls), "main", (_e, from, to) =>
      fallbacks.push(`${from.modelId}->${to.modelId}`),
    );
    const { text } = await ask(model);
    assert.equal(text, "legacy");
    assert.deepEqual(fallbacks, ["claude-mock->mock-legacy"]);
    assert.equal(claudeCalls[0].maxOutputTokens, CLAUDE_MIN_OUTPUT_TOKENS);
    assert.equal(legacyCalls[0].maxOutputTokens, 400);
    // Geçici hata: sonraki çağrıda Claude yeniden denenir
    await ask(model);
    assert.equal(claudeCalls.length, 2);
  }
});

test("kalıcı Claude hatası (kredi bitti, limit, anahtar): aynı işte Claude bir daha denenmez", async () => {
  const credit = apiError(400, '{"error":{"type":"invalid_request_error","message":"Your credit balance is too low"}}');
  const limit = apiError(400, '{"error":{"message":"You have reached your specified API usage limits"}}');
  for (const error of [credit, limit, apiError(401), apiError(403)]) {
    assert.equal(isPersistentClaudeError(error), true);
    const claudeCalls: Call[] = [];
    const model = withClaudeFallback(failingModel(error, claudeCalls), textModel("legacy"), "fast", () => {});
    await ask(model);
    await ask(model);
    assert.equal(claudeCalls.length, 1);
  }
  assert.equal(isPersistentClaudeError(apiError(429)), false);
  assert.equal(isPersistentClaudeError(apiError(400, "invalid schema")), false);
});

test("API hatası olmayan hata (iptal, kod hatası) yedeğe düşmez", async () => {
  const legacyCalls: Call[] = [];
  const model = withClaudeFallback(failingModel(new TypeError("kod hatası")), textModel("legacy", legacyCalls), "main", () => {});
  await assert.rejects(ask(model), /kod hatası/);
  assert.equal(legacyCalls.length, 0);
});

test("ajan başına model eşlemesi (SRA_AGENT_MODELS) varken de önce Claude, hatada Groq zinciri", async () => {
  const fallbacks: string[] = [];
  const usage: UsageRecord[] = [];
  const model = getAgentModel("market", { market: "groq-a" }, claudeEnv, {
    onFallback: (_e, from, to) => fallbacks.push(`${from.modelId}->${to.modelId}`),
    onUsage: (u) => usage.push(u),
    create: { claude: () => failingModel(apiError(503)), groq: () => textModel("groq"), lite: () => textModel("lite") },
  });
  const { text } = await ask(model);
  assert.equal(text, "groq");
  assert.equal(fallbacks.length, 1);
  assert.deepEqual(
    usage.map((u) => u.modelId),
    ["mock-groq"],
  );
});

test("maliyet: Claude fiyat tablosu, Haiku 5.5 uzun prompt fiyatı, bilinmeyen Claude pahalı", () => {
  const u = (modelId: string, inputTokens: number, outputTokens: number): UsageRecord => ({
    provider: "anthropic.messages",
    modelId,
    inputTokens,
    outputTokens,
  });
  const close = (a: number, b: number) => assert.ok(Math.abs(a - b) < 1e-12, `${a} != ${b}`);
  // 1M girdi + 1M çıktı
  close(estimateCostUsd(0, [u("claude-haiku-5-5", 1_000_000, 1_000_000)]), 0.5 * 1 + 2.5 * 1); // >100K prompt
  close(estimateCostUsd(0, [u("claude-haiku-5-5", 100_000, 10_000)]), (100_000 * 0.1 + 10_000 * 0.5) / 1e6);
  close(estimateCostUsd(0, [u("claude-haiku-5-5", 100_001, 10_000)]), (100_001 * 0.5 + 10_000 * 2.5) / 1e6);
  close(estimateCostUsd(0, [u("claude-sonnet-5-5", 20_000, 5_000)]), (20_000 * 2 + 5_000 * 10) / 1e6);
  close(estimateCostUsd(0, [u("claude-opus-5-5", 1_000, 1_000)]), (1_000 * 4 + 1_000 * 20) / 1e6);
  assert.deepEqual(ratesFor(u("claude-gelecek-model", 1, 1)), { input: 10, output: 50 });
  // Legacy fiyatları ve Tavily değişmedi
  close(
    estimateCostUsd(2, [{ provider: "groq.chat", modelId: "x", inputTokens: 1_000_000, outputTokens: 0 }]),
    2 * 0.008 + 0.15,
  );
  close(estimateCostUsd(0, [{ provider: "google.generative-ai", modelId: "x", inputTokens: 0, outputTokens: 1_000_000 }]), 9);
});

test("bütçe: Sonnet 5.5 ile 1 $ sınırı yaklaşık kaç token'a denk (bilgi amaçlı, ÖRNEK)", () => {
  // 150K girdi + 50K çıktı (düşünme dahil) = 0.30 + 0.50 = 0.80 $ < 1 $
  const cost = estimateCostUsd(0, [
    { provider: "anthropic.messages", modelId: "claude-sonnet-5-5", inputTokens: 150_000, outputTokens: 50_000 },
  ]);
  assert.ok(Math.abs(cost - 0.8) < 1e-9);
});
