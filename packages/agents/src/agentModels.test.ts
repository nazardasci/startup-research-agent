import { test } from "node:test";
import assert from "node:assert/strict";
import { APICallError, generateText } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import {
  agentModelId,
  agentModelsFromEnv,
  getAgentModel,
  pacingWaitMs,
  parseAgentModels,
  PACING_MAX_WAIT_MS,
  recordRateLimit,
  withPacing,
  type PacingState,
} from "./agentModels.ts";
import { DEFAULT_GROQ_MODEL, getModel, type AgentModel } from "./models.ts";

// Sahte anahtarlar ve model adları: ağ isteği yapılmaz (ÖRNEK DEĞER)
const env = { GOOGLE_GENERATIVE_AI_API_KEY: "test-google", GROQ_API_KEY: "test-groq" };
const SAMPLE =
  "market=openai/gpt-oss-120b,competitors=openai/gpt-oss-120b,patents=openai/gpt-oss-20b,grants=qwen/qwen3.8-27b";

function usage() {
  return {
    inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
    outputTokens: { total: 1, text: 1, reasoning: undefined },
  };
}

function okModel(modelId: string, headers?: Record<string, string>) {
  return new MockLanguageModelV4({
    provider: "groq.chat",
    modelId,
    doGenerate: async () => ({
      content: [{ type: "text", text: modelId }],
      finishReason: { unified: "stop", raw: undefined },
      usage: usage(),
      warnings: [],
      response: headers ? { headers } : undefined,
    }),
  });
}

function rateLimited(modelId: string) {
  return new MockLanguageModelV4({
    provider: "groq.chat",
    modelId,
    doGenerate: async () => {
      throw new APICallError({
        message: `Rate limit reached for model \`${modelId}\`. Please try again in 2s.`,
        url: "https://example.test",
        requestBodyValues: {},
        statusCode: 429,
      });
    },
  });
}

test("parseAgentModels: örnek değer, boşluklar, boş değer", () => {
  assert.deepEqual(parseAgentModels(SAMPLE), {
    market: "openai/gpt-oss-120b",
    competitors: "openai/gpt-oss-120b",
    patents: "openai/gpt-oss-20b",
    grants: "qwen/qwen3.8-27b",
  });
  assert.deepEqual(parseAgentModels(" market = a/b , ,grants=c "), { market: "a/b", grants: "c" });
  assert.equal(parseAgentModels(undefined), null);
  assert.equal(parseAgentModels("   "), null);
  assert.equal(parseAgentModels(","), null);
});

test("parseAgentModels: biçim hatası, bilinmeyen ve tekrar eden ajan hata verir", () => {
  for (const bad of ["market", "market=", "=x", "markets=x", "market=a,market=b", "market=a b"]) {
    assert.throws(() => parseAgentModels(bad), /SRA_AGENT_MODELS/, bad);
  }
});

test("agentModelsFromEnv: geçersizse ya da fast Gemini ise eşleme yok, uyarı var", () => {
  assert.deepEqual(agentModelsFromEnv({}), { map: null });
  assert.equal(agentModelsFromEnv({ SRA_AGENT_MODELS: SAMPLE }).map?.grants, "qwen/qwen3.8-27b");
  const bad = agentModelsFromEnv({ SRA_AGENT_MODELS: "foo=bar" });
  assert.equal(bad.map, null);
  assert.match(bad.warning!, /bilinmeyen ajan/);
  const google = agentModelsFromEnv({ SRA_AGENT_MODELS: SAMPLE, MODEL_FAST_PROVIDER: "google" });
  assert.equal(google.map, null);
  assert.ok(google.warning);
});

test("agentModelId: eşlemede yoksa GROQ_MODEL", () => {
  const map = parseAgentModels("market=x")!;
  assert.equal(agentModelId("market", map, {}), "x");
  assert.equal(agentModelId("grants", map, {}), DEFAULT_GROQ_MODEL);
  assert.equal(agentModelId("grants", map, { GROQ_MODEL: "y" }), "y");
});

test("değişken yokken eski davranış: getAgentModel = getModel('fast')", () => {
  for (const agent of ["market", "competitors", "patents", "grants"] as const) {
    const a = getAgentModel(agent, null, env);
    const b = getModel("fast", env);
    assert.equal(a.provider, b.provider);
    assert.equal(a.modelId, b.modelId);
  }
  // Eşlemede olmayan ajan da varsayılanda kalır
  assert.equal(getAgentModel("grants", { market: "openai/gpt-oss-20b" }, env).modelId, DEFAULT_GROQ_MODEL);
  assert.equal(getAgentModel("patents", parseAgentModels(SAMPLE), env).modelId, "openai/gpt-oss-20b");
});

const noWait = { sleep: async () => {}, onRetry: () => {} };

test("yedek zinciri: kendi modeli 429 (bekle-tekrar) -> diğer Groq modelleri -> lite; geçişler bildirilir", async () => {
  const models = new Map<string, MockLanguageModelV4>([
    ["openai/gpt-oss-120b", rateLimited("openai/gpt-oss-120b")],
    ["openai/gpt-oss-20b", rateLimited("openai/gpt-oss-20b")],
    ["qwen/qwen3.8-27b", rateLimited("qwen/qwen3.8-27b")],
  ]);
  const lite = okModel("gemini-lite");
  const hops: string[] = [];
  const used: string[] = [];
  const model = getAgentModel("market", parseAgentModels(SAMPLE), env, {
    ...noWait,
    create: { groq: (id) => models.get(id)! as unknown as AgentModel, lite: () => lite as unknown as AgentModel },
    onFallback: (_e, from, to) => hops.push(`${from.modelId}->${to.modelId}`),
    onUsage: (u) => used.push(u.modelId),
    pacing: { state: new Map() },
  });

  const { text } = await generateText({ model, prompt: "x", maxRetries: 0 });
  assert.equal(text, "gemini-lite");
  assert.deepEqual(hops, [
    "openai/gpt-oss-120b->openai/gpt-oss-20b",
    "openai/gpt-oss-20b->qwen/qwen3.8-27b",
    "qwen/qwen3.8-27b->gemini-lite",
  ]);
  // Kendi modeli 1 + 2 tekrar; diğerleri beklemeden 1 kez
  assert.equal(models.get("openai/gpt-oss-120b")!.doGenerateCalls.length, 3);
  assert.equal(models.get("openai/gpt-oss-20b")!.doGenerateCalls.length, 1);
  assert.equal(models.get("qwen/qwen3.8-27b")!.doGenerateCalls.length, 1);
  assert.deepEqual(used, ["gemini-lite"]);
});

test("yedek zinciri: ilk diğer Groq modeli yanıt verirse lite'a gidilmez", async () => {
  const lite = okModel("gemini-lite");
  const model = getAgentModel("grants", parseAgentModels(SAMPLE), env, {
    ...noWait,
    create: {
      groq: (id) => (id === "qwen/qwen3.8-27b" ? rateLimited(id) : okModel(id)) as unknown as AgentModel,
      lite: () => lite as unknown as AgentModel,
    },
    onFallback: () => {},
    pacing: { state: new Map() },
  });
  const { text } = await generateText({ model, prompt: "x", maxRetries: 0 });
  assert.equal(text, "openai/gpt-oss-120b");
  assert.equal(lite.doGenerateCalls.length, 0);
});

test("tempo: başlıklar kaydedilir; kalan az ise reset kadar (en fazla 20 sn) beklenir", () => {
  const state: PacingState = new Map();
  recordRateLimit(state, "m", { "x-ratelimit-remaining-tokens": "900", "x-ratelimit-reset-tokens": "7.5s" }, 1000);
  assert.equal(pacingWaitMs(state, "m", 1000), 7500);
  assert.equal(pacingWaitMs(state, "m", 9000), 0, "reset geçti");
  recordRateLimit(state, "m", { "x-ratelimit-remaining-tokens": "100", "x-ratelimit-reset-tokens": "1m5s" }, 0);
  assert.equal(pacingWaitMs(state, "m", 0), PACING_MAX_WAIT_MS);
  recordRateLimit(state, "m", { "x-ratelimit-remaining-tokens": "5000", "x-ratelimit-reset-tokens": "3s" }, 0);
  assert.equal(pacingWaitMs(state, "m", 0), 0, "yeterli token");
  recordRateLimit(state, "other", undefined);
  assert.equal(state.has("other"), false);
  assert.equal(pacingWaitMs(state, "unknown"), 0);
});

test("withPacing: düşük kalan token sonraki istekten önce bekletir", async () => {
  const state: PacingState = new Map();
  const waits: number[] = [];
  const inner = okModel("m", { "x-ratelimit-remaining-tokens": "800", "x-ratelimit-reset-tokens": "3s" });
  const model = withPacing(inner as unknown as AgentModel, {
    state,
    sleep: async (ms) => void waits.push(ms),
    onWait: () => {},
  });
  await generateText({ model, prompt: "x", maxRetries: 0 });
  assert.deepEqual(waits, []);
  assert.equal(state.get("m")!.remaining, 800);
  await generateText({ model, prompt: "x", maxRetries: 0 });
  assert.equal(waits.length, 1);
  assert.ok(waits[0] > 2000 && waits[0] <= 3000);
});
