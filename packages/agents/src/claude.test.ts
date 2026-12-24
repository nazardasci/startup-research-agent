import { test } from "node:test";
import assert from "node:assert/strict";
import { APICallError, generateText } from "ai";
import { MockLanguageModelV4 } from "ai/test";
import { getAgentModel } from "./agentModels.ts";
import { getTaskModel } from "./models.ts";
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
  selectLlmForUser,
  shortUserId,
  withClaudeFallback,
  type AgentModel,
  type UsageRecord,
} from "./models.ts";

// Claude sağlayıcı seçimi, yedeğe düşme ve maliyet. Hiçbir ağ isteği yapılmaz:
// anahtarlar ÖRNEK DEĞERDİR, modeller sahtedir (MockLanguageModelV4).

const legacyEnv = { GOOGLE_GENERATIVE_AI_API_KEY: "test-google", GROQ_API_KEY: "test-groq" };
// İzinli kullanıcı için seçilmiş ortam (SRA_CLAUDE_USER_IDS; id'ler ÖRNEK)
const ALLOWED_USER = "11111111-aaaa-4bbb-8ccc-000000000001";
const OTHER_USER = "22222222-aaaa-4bbb-8ccc-000000000002";
const baseClaudeEnv = { ...legacyEnv, SRA_LLM_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "test-anthropic", SRA_CLAUDE_USER_IDS: ALLOWED_USER };
const claudeEnv = selectLlmForUser(ALLOWED_USER, baseClaudeEnv).env;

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
  // İzin işareti olmadan (selectLlmForUser'dan geçmeden) Claude yok
  assert.equal(resolveLlmProvider({ SRA_LLM_PROVIDER: " Anthropic ", ANTHROPIC_API_KEY: "x" }), "legacy");
  assert.equal(resolveLlmProvider(claudeEnv), "anthropic");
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

// ---------- Hangi adım hangi modeli seçer ----------

test("adım -> model: Claude'da sadece ana ajan (ön rapor, detaylı rapor) MAIN; geri kalanı FAST (Haiku)", async () => {
  const { MODEL_TASKS, getTaskModel } = await import("./models.ts");
  const expected = {
    scan: "claude-haiku-5-5",
    lead: "claude-haiku-5-5",
    define: "claude-haiku-5-5",
    plausibility: "claude-haiku-5-5",
    document_summary: "claude-haiku-5-5",
    prescreen: "claude-haiku-5-5",
    translation: "claude-haiku-5-5",
    preliminary: "claude-sonnet-5-5",
    full_report: "claude-sonnet-5-5",
    plan: "claude-sonnet-5-5",
    strategy: "claude-sonnet-5-5",
  } as const;
  assert.deepEqual(Object.keys(MODEL_TASKS).sort(), Object.keys(expected).sort());
  for (const [task, modelId] of Object.entries(expected)) {
    assert.equal(getTaskModel(task as keyof typeof expected, claudeEnv).modelId, modelId, task);
  }
  // SRA_CLAUDE_MODEL_FAST belge özeti, ön eleme, çeviri ve makullük kontrolünü değiştirir; MAIN'i değil
  const custom = { ...claudeEnv, SRA_CLAUDE_MODEL_FAST: "claude-fast-x", SRA_CLAUDE_MODEL_MAIN: "claude-main-y" };
  for (const task of ["document_summary", "prescreen", "translation", "plausibility", "lead"] as const) {
    assert.equal(getTaskModel(task, custom).modelId, "claude-fast-x", task);
  }
  assert.equal(getTaskModel("full_report", custom).modelId, "claude-main-y");
});

test("adım -> model: legacy'de eski seçim aynen (belge özeti, ön eleme, çeviri Gemini zincirinde)", async () => {
  const { getTaskModel } = await import("./models.ts");
  for (const task of ["document_summary", "prescreen", "translation", "preliminary", "full_report"] as const) {
    assert.equal(getTaskModel(task, legacyEnv).modelId, DEFAULT_GEMINI_MODEL, task);
  }
  for (const task of ["scan", "lead", "define", "plausibility"] as const) {
    assert.equal(getTaskModel(task, legacyEnv).modelId, DEFAULT_GROQ_MODEL, task);
  }
});

test("FAST adımı Claude hatasında kendi legacy zincirine düşer; FAST eforu (low) gönderilir", async () => {
  const { getTaskModel } = await import("./models.ts");
  const calls: { model: string; effort: unknown; max: unknown }[] = [];
  const originalFetch = globalThis.fetch;
  // Ağ yok: Anthropic isteği 529 döner, Gemini isteği sahte yanıt (ÖRNEK)
  globalThis.fetch = (async (url: string | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}"));
    if (String(url).includes("anthropic")) {
      calls.push({ model: body.model, effort: body.output_config?.effort, max: body.max_tokens });
      return new Response(JSON.stringify({ type: "error", error: { type: "overloaded_error", message: "Overloaded" } }), {
        status: 529,
        headers: { "content-type": "application/json" },
      });
    }
    calls.push({ model: String(url).match(/models\/([^:]+)/)?.[1] ?? "?", effort: undefined, max: undefined });
    return new Response(
      JSON.stringify({ candidates: [{ content: { parts: [{ text: "yedek" }], role: "model" }, finishReason: "STOP" }], usageMetadata: { promptTokenCount: 1, candidatesTokenCount: 1 } }),
      { status: 200, headers: { "content-type": "application/json" } },
    );
  }) as typeof fetch;
  try {
    const fallbacks: string[] = [];
    const model = getTaskModel("document_summary", claudeEnv, { onFallback: (_e, from, to) => fallbacks.push(`${from.modelId}->${to.modelId}`) });
    const { text } = await generateText({ model, prompt: "örnek", maxRetries: 0, maxOutputTokens: 400 });
    assert.equal(text, "yedek");
    assert.equal(calls[0].model, "claude-haiku-5-5");
    assert.equal(calls[0].effort, "low");
    assert.equal(calls[0].max, 4000);
    assert.equal(calls.at(-1)?.model, DEFAULT_GEMINI_MODEL);
    assert.equal(fallbacks[0], `claude-haiku-5-5->${DEFAULT_GEMINI_MODEL}`);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

// ---------- İzinli hesaplar (SRA_CLAUDE_USER_IDS) ----------

test("kurum: claude_enabled kurumun üyesi listede olmasa da Claude (allowed_org); kapalıysa legacy", () => {
  const org = selectLlmForUser(OTHER_USER, baseClaudeEnv, { orgClaudeEnabled: true });
  assert.deepEqual([org.provider, org.reason], ["anthropic", "allowed_org"]);
  assert.equal(getTaskModel("full_report", org.env).modelId, "claude-sonnet-5-5");
  // İzin listesi boşken de kurum izni yeter
  const noList = selectLlmForUser(OTHER_USER, { ...baseClaudeEnv, SRA_CLAUDE_USER_IDS: "" }, { orgClaudeEnabled: true });
  assert.equal(noList.reason, "allowed_org");
  // Listedeki kullanıcı: kurumdan bağımsız allowed_user
  assert.equal(selectLlmForUser(ALLOWED_USER, baseClaudeEnv, { orgClaudeEnabled: false }).reason, "allowed_user");
  const off = selectLlmForUser(OTHER_USER, baseClaudeEnv, { orgClaudeEnabled: false });
  assert.deepEqual([off.provider, off.reason], ["legacy", "not_allowed"]);
  assert.equal(getTaskModel("full_report", off.env).modelId, DEFAULT_GEMINI_MODEL);
  // Claude kapalıysa (legacy seçili) kurum izni bir şey değiştirmez; id yoksa no_user
  assert.equal(selectLlmForUser(OTHER_USER, { ...baseClaudeEnv, SRA_LLM_PROVIDER: "legacy" }, { orgClaudeEnabled: true }).provider, "legacy");
  assert.equal(selectLlmForUser(null, baseClaudeEnv, { orgClaudeEnabled: true }).reason, "no_user");
});

test("izin listesi: listedeki kullanıcı Claude, listede olmayan ve id'siz legacy", () => {
  const listed = selectLlmForUser(ALLOWED_USER, baseClaudeEnv);
  assert.deepEqual([listed.provider, listed.reason], ["anthropic", "allowed_user"]);
  assert.equal(getTaskModel("prescreen", listed.env).modelId, "claude-haiku-5-5");
  assert.equal(getTaskModel("full_report", listed.env).modelId, "claude-sonnet-5-5");
  // Büyük harf / boşluk farkı önemsiz; birden fazla id
  const many = { ...baseClaudeEnv, SRA_CLAUDE_USER_IDS: ` ${OTHER_USER.toUpperCase()} , ${ALLOWED_USER} ` };
  assert.equal(selectLlmForUser(OTHER_USER, many).provider, "anthropic");

  for (const [user, reason] of [
    [OTHER_USER, "not_allowed"],
    [null, "no_user"],
    ["", "no_user"],
  ] as const) {
    const s = selectLlmForUser(user, baseClaudeEnv);
    assert.deepEqual([s.provider, s.reason], ["legacy", reason]);
    assert.equal(getTaskModel("prescreen", s.env).modelId, DEFAULT_GEMINI_MODEL);
    assert.equal(getTaskModel("scan", s.env).modelId, DEFAULT_GROQ_MODEL);
  }
});

test("izin listesi boş ya da yoksa Claude kimse için kullanılmaz", () => {
  for (const ids of [undefined, "", " , "]) {
    const s = selectLlmForUser(ALLOWED_USER, { ...baseClaudeEnv, SRA_CLAUDE_USER_IDS: ids });
    assert.deepEqual([s.provider, s.reason], ["legacy", "not_allowed"]);
    assert.equal(getTaskModel("full_report", s.env).modelId, DEFAULT_GEMINI_MODEL);
  }
  // legacy seçili ya da anahtar yoksa da legacy
  assert.equal(selectLlmForUser(ALLOWED_USER, { ...baseClaudeEnv, SRA_LLM_PROVIDER: "legacy" }).reason, "legacy_selected");
  resetLlmProviderWarnings();
  const original = console.warn;
  console.warn = () => {};
  try {
    assert.equal(selectLlmForUser(ALLOWED_USER, { ...baseClaudeEnv, ANTHROPIC_API_KEY: "" }).reason, "no_key");
  } finally {
    console.warn = original;
  }
});

test("izin işareti dışarıdan verilemez; doğrudan getModel(process.env) legacy kalır", () => {
  const forged = { ...baseClaudeEnv, SRA_INTERNAL_CLAUDE_USER_APPROVED: "1" };
  const s = selectLlmForUser(OTHER_USER, forged);
  assert.equal(s.provider, "legacy");
  assert.equal(s.env.SRA_INTERNAL_CLAUDE_USER_APPROVED, undefined);
  assert.equal(getModel("main", baseClaudeEnv).modelId, DEFAULT_GEMINI_MODEL);
});

test("log için id kısaltma: sadece ilk 8 karakter", () => {
  assert.equal(shortUserId(ALLOWED_USER), "11111111");
  assert.equal(shortUserId(null), "-");
});
