import { test } from "node:test";
import assert from "node:assert/strict";
import { MockLanguageModelV4 } from "ai/test";
import { estimateCostUsd, SCORE_WEIGHTS } from "@sra/agents";
import type {
  AgentModel,
  FullReportInput,
  FullReportResult,
  PlanInput,
  PreliminaryResult,
  ScanAgentDeps,
  ScanAgentInput,
  ScanAgentResult,
  UsageListener,
} from "@sra/agents";
import type { AgentName, AgentOutput, FullReport, IdeaDefinition, PreliminaryReport, Source } from "@sra/shared";
import type { Logger } from "./log.ts";
import {
  DEFAULT_SCAN_CONCURRENCY,
  DEFAULT_SPLIT_SCAN_CONCURRENCY,
  leadAgentFromEnv,
  poolByKey,
  runDeepJob,
  runScanJob,
  scanConcurrencyFromEnv,
  type ScanJobDeps,
} from "./scan-job.ts";
import { agentModelDeps } from "./agent-models.ts";
import {
  pickReportLanguage,
  scoreBreakdown,
  type AgentRunPatch,
  type JobFinish,
  type JobRow,
  type JobStore,
  type FullReportRow,
  type PreliminaryReportRow,
  type ScanContext,
} from "./store.ts";
import { drainOptions, processJob, runLoop, STALE_ERROR } from "./worker.ts";

// Worker testleri: bellekteki sahte veritabanı + sahte ajanlar (ağ yok).
// Tüm veriler ÖRNEKTİR.

const definition: IdeaDefinition = {
  title: "İkinci El Ders Kitabı Platformu",
  problem: "Ders kitapları pahalı",
  target_customer: "Üniversite öğrencileri",
  solution: "Kampüste elden teslim",
  value_proposition: "Daha ucuz kitap",
  sector: "Eğitim",
  geography: "Türkiye",
  revenue_model: "Komisyon",
  stage: "idea",
  keywords_tr: ["ikinci el kitap"],
  keywords_en: ["used textbooks"],
};

const job = (over: Partial<JobRow> = {}): JobRow => ({
  id: "job-1",
  idea_version_id: "v-1",
  type: "scan",
  status: "running",
  budget_usd: 0.1,
  spent_usd: 0,
  started_at: new Date().toISOString(),
  ...over,
});

class FakeStore implements JobStore {
  runs = new Map<AgentName, AgentRunPatch[]>();
  sources: Source[] = [];
  finished: JobFinish[] = [];
  spent: number[] = [];
  reports: PreliminaryReportRow[] = [];
  queue: JobRow[] = [];
  staleCalls = 0;
  context: { definition: unknown; locale: string };
  constructor(context = { definition: definition as unknown, locale: "tr" }) {
    this.context = context;
  }
  async claimNextJob() {
    return this.queue.shift() ?? null;
  }
  async loadJobContext() {
    return this.context;
  }
  async initAgentRuns(_: string, agents: readonly AgentName[]) {
    for (const a of agents) this.runs.set(a, [{ status: "waiting" }]);
  }
  async updateAgentRun(_: string, agent: AgentName, patch: AgentRunPatch) {
    this.runs.get(agent)!.push(patch);
  }
  async saveSources(_: string, sources: Source[]) {
    this.sources.push(...sources);
  }
  async updateSpent(_: string, usd: number) {
    this.spent.push(usd);
  }
  async saveReport(row: PreliminaryReportRow) {
    this.reports.push(row);
  }
  fullReports: FullReportRow[] = [];
  scanContext: ScanContext = { scanJobId: null, outputs: [], preliminary: null };
  async loadScanContext() {
    return this.scanContext;
  }
  async saveFullReport(row: FullReportRow) {
    this.fullReports.push(row);
  }
  async finishJob(_: string, finish: JobFinish) {
    this.finished.push(finish);
  }
  async failStaleJobs() {
    this.staleCalls++;
    return [];
  }
  statuses() {
    return Object.fromEntries([...this.runs].map(([a, p]) => [a, p.map((x) => x.status).join(">")]));
  }
}

const silentLog: Logger = { info: () => {}, warn: () => {}, error: () => {} };

function output(agent: AgentName): AgentOutput {
  const src: Source = {
    id: `${agent[0]}1`,
    url: `https://example.com/${agent}`,
    title: agent,
    snippet: "örnek",
    accessed_at: new Date().toISOString(),
  };
  return {
    agent,
    mode: "scan",
    status: "ok",
    findings: [{ claim: "örnek bulgu", source_ids: [src.id] }],
    score: { criterion: "market", value: 3, rationale: "örnek", source_ids: [src.id] },
    sources: [src],
    confidence: "medium",
    cost_usd: 0,
    errors: [],
  };
}

// Sahte ana ajan sonucu (içerik testte önemli değil; ÖRNEK)
const preliminaryResult: PreliminaryResult = {
  report: { summary: "örnek" } as PreliminaryReport,
  score: { score: 60, band: "medium", items: [], weights: SCORE_WEIGHTS },
  errors: [],
};

type FakeAgent = (input: ScanAgentInput, deps: ScanAgentDeps & { onUsage: UsageListener }, attempt: number) => Promise<ScanAgentResult>;

function makeDeps(store: FakeStore, agentImpl: FakeAgent, over: Partial<ScanJobDeps> = {}): ScanJobDeps {
  const attempts = new Map<AgentName, number>();
  return {
    store,
    log: silentLog,
    search: async () => [],
    // Sahte model: gerçek çağrı yok, sadece kullanım bildirimi için taşıyıcı
    makeModel: (onUsage) => ({ onUsage }) as unknown as AgentModel,
    runAgent: (input, deps) => {
      const n = (attempts.get(input.agent) ?? 0) + 1;
      attempts.set(input.agent, n);
      const onUsage = (deps.model as unknown as { onUsage: UsageListener }).onUsage;
      return agentImpl(input, { ...deps, onUsage }, n);
    },
    runPreliminary: async () => preliminaryResult,
    makeMainModel: (onUsage) => ({ onUsage }) as unknown as AgentModel,
    agentTimeoutMs: 50,
    retryDelayMs: 0,
    ...over,
  };
}

test("4 ajan başarılı: her biri waiting>running>done, kaynaklar yazılır, iş done", async () => {
  const store = new FakeStore();
  const deps = makeDeps(store, async (input, d) => {
    // Aynı sorgu iki kez: önbellek sayesinde 1 kredi
    await d.search!("q", { maxResults: 5 });
    await d.search!("q", { maxResults: 5 });
    await d.search!("q2", { maxResults: 5 });
    d.onUsage({ provider: "groq.chat", modelId: "openai/gpt-oss-120b", inputTokens: 1000, outputTokens: 500 });
    return { output: output(input.agent), errors: [] };
  });

  const finish = await runScanJob(job(), deps);

  assert.equal(finish.status, "done");
  assert.deepEqual(new Set(Object.values(store.statuses())), new Set(["waiting>running>done"]));
  assert.equal(store.sources.length, 4);
  // 4 ajan x (2 kredi x 0.008 + token) ≈ 0.0644
  assert.ok(Math.abs(finish.spent_usd - 4 * (0.016 + (1000 * 0.15 + 500 * 0.6) / 1e6)) < 1e-9);
  const marketRun = store.runs.get("market")!.at(-1)!;
  assert.ok((marketRun.cost_usd ?? 0) > 0);
  assert.equal(marketRun.output?.cost_usd, marketRun.cost_usd);
  // Ana ajan 4 çıktıyla çalıştı, ön rapor yazıldı
  assert.equal(store.reports.length, 1);
  assert.equal(store.reports[0].score.score, 60);
  assert.equal(store.reports[0].idea_version_id, "v-1");
});

for (const concurrency of [undefined, 1, 4]) {
  test(`tarama: aynı anda en fazla ${concurrency ?? `${DEFAULT_SCAN_CONCURRENCY} (varsayılan)`} ajan, 4'ü de çalışır`, async () => {
    const store = new FakeStore();
    let running = 0;
    let maxRunning = 0;
    const deps = makeDeps(
      store,
      async (input) => {
        running++;
        maxRunning = Math.max(maxRunning, running);
        await new Promise((r) => setTimeout(r, 5));
        running--;
        return { output: output(input.agent), errors: [] };
      },
      concurrency === undefined ? {} : { scanConcurrency: concurrency },
    );
    const finish = await runScanJob(job(), deps);
    assert.equal(maxRunning, concurrency ?? DEFAULT_SCAN_CONCURRENCY);
    assert.equal(store.runs.size, 4);
    assert.notEqual(finish.status, "failed");
  });
}

test("SRA_SCAN_CONCURRENCY: geçerli tam sayı, ajan sayısıyla sınırlı; geçersizse varsayılan 2", () => {
  assert.equal(scanConcurrencyFromEnv({}), 2);
  assert.equal(scanConcurrencyFromEnv({ SRA_SCAN_CONCURRENCY: "3" }), 3);
  assert.equal(scanConcurrencyFromEnv({ SRA_SCAN_CONCURRENCY: "10" }), 4);
  for (const bad of ["0", "-1", "1.5", "abc", " "]) assert.equal(scanConcurrencyFromEnv({ SRA_SCAN_CONCURRENCY: bad }), 2);
});

test("SRA_AGENT_MODELS varken eşzamanlılık varsayılanı 3; SRA_SCAN_CONCURRENCY üst sınır olarak kalır", () => {
  assert.equal(scanConcurrencyFromEnv({}, true), DEFAULT_SPLIT_SCAN_CONCURRENCY);
  assert.equal(DEFAULT_SPLIT_SCAN_CONCURRENCY, 3);
  assert.equal(scanConcurrencyFromEnv({ SRA_SCAN_CONCURRENCY: "2" }, true), 2);
  assert.equal(scanConcurrencyFromEnv({ SRA_SCAN_CONCURRENCY: "x" }, true), 3);
});

// ÖRNEK eşleme (gerçek çağrı yapılmaz)
const SPLIT = "market=openai/gpt-oss-120b,competitors=openai/gpt-oss-120b,patents=openai/gpt-oss-20b,grants=qwen/qwen3.8-27b";

test("agentModelDeps: değişken yokken eski davranış (modelKey yok, eşzamanlılık 2, fast modeli)", () => {
  const d = agentModelDeps({ GROQ_API_KEY: "test", GOOGLE_GENERATIVE_AI_API_KEY: "test" }, silentLog);
  assert.equal(d.agentModels, null);
  assert.equal(d.modelKey, undefined);
  assert.equal(d.scanConcurrency, 2);
  assert.equal(d.makeModel(() => {}, () => {}, "grants").modelId, "openai/gpt-oss-120b");
});

test("agentModelDeps: geçersiz değişken uyarı verir ve eski davranışa döner", () => {
  const warnings: string[] = [];
  const log = { ...silentLog, warn: (m: string) => void warnings.push(m) };
  const d = agentModelDeps({ SRA_AGENT_MODELS: "grant=x" }, log);
  assert.equal(d.agentModels, null);
  assert.equal(d.modelKey, undefined);
  assert.equal(warnings.length, 1);
});

test("agentModelDeps: eşleme varsa ajan kendi modelini alır, modelKey ve eşzamanlılık 3", () => {
  const d = agentModelDeps({ SRA_AGENT_MODELS: SPLIT, GROQ_API_KEY: "test", GOOGLE_GENERATIVE_AI_API_KEY: "test" }, silentLog);
  assert.equal(d.scanConcurrency, 3);
  assert.equal(d.modelKey!("competitors"), "openai/gpt-oss-120b");
  assert.equal(d.makeModel(() => {}, () => {}, "patents").modelId, "openai/gpt-oss-20b");
  assert.equal(d.makeModel(() => {}, () => {}, "grants").modelId, "qwen/qwen3.8-27b");
});

test("poolByKey: aynı anahtar sırayla, farklı anahtarlar paralel, üst sınır korunur", async () => {
  const keys: Record<string, string> = { a: "m1", b: "m1", c: "m2", d: "m3", e: "m2" };
  const running = new Set<string>();
  let max = 0;
  const overlaps: string[] = [];
  const results = await poolByKey(Object.keys(keys), 3, (k) => keys[k], async (k) => {
    for (const r of running) if (keys[r] === keys[k]) overlaps.push(`${r}+${k}`);
    running.add(k);
    max = Math.max(max, running.size);
    await new Promise((r) => setTimeout(r, 5));
    running.delete(k);
    if (k === "d") throw new Error("boom");
    return k;
  });
  assert.deepEqual(overlaps, []);
  assert.equal(max, 3);
  assert.deepEqual(results.map((r) => r.status), ["fulfilled", "fulfilled", "fulfilled", "rejected", "fulfilled"]);
  assert.deepEqual(await poolByKey([], 3, String, async () => 1), []);
});

for (const mode of ["scan", "deep"] as const) {
  test(`${mode}: aynı modeldeki ajanlar (market, competitors) sırayla, diğerleri onlarla paralel`, async () => {
    const store = new FakeStore();
    const modelOf: Record<AgentName, string> = { market: "m120", competitors: "m120", patents: "m20", grants: "qwen" };
    const running = new Set<AgentName>();
    const overlaps: string[] = [];
    let parallelWithMarket = false;
    const deps = makeDeps(
      store,
      async (input) => {
        for (const r of running) if (modelOf[r] === modelOf[input.agent]) overlaps.push(`${r}+${input.agent}`);
        if (running.has("market") && modelOf[input.agent] !== "m120") parallelWithMarket = true;
        running.add(input.agent);
        await new Promise((r) => setTimeout(r, 5));
        running.delete(input.agent);
        return { output: output(input.agent), errors: [] };
      },
      { scanConcurrency: 3, modelKey: (agent) => modelOf[agent], runFull: async () => { throw new Error("yok"); } },
    );
    const finish = mode === "scan" ? await runScanJob(job(), deps) : await runDeepJob({ ...job(), type: "deep" } as JobRow, deps);
    assert.deepEqual(overlaps, []);
    assert.ok(parallelWithMarket, "farklı modeldeki ajan market ile aynı anda çalışmalı");
    assert.equal(store.runs.size, 4);
    assert.notEqual(finish.status, "failed");
  });
}

test("ana ajan: eksik ajanlar iletilir, maliyeti harcamaya eklenir; hata verirse iş partial", async () => {
  const store = new FakeStore();
  let seen: { outputs: number; missing: AgentName[]; locale: string } | null = null;
  const finish = await runScanJob(
    job(),
    makeDeps(
      store,
      async (input) => (input.agent === "grants" ? { output: null, errors: ["yok"] } : { output: output(input.agent), errors: [] }),
      {
        runPreliminary: async (input, d) => {
          seen = { outputs: input.outputs.length, missing: input.missing, locale: input.locale };
          (d.model as unknown as { onUsage: UsageListener }).onUsage({
            provider: "google.generative-ai",
            modelId: "gemini",
            inputTokens: 1000,
            outputTokens: 1000,
          });
          return preliminaryResult;
        },
      },
    ),
  );
  assert.deepEqual(seen, { outputs: 3, missing: ["grants"], locale: "tr" });
  assert.equal(finish.status, "partial");
  assert.match(finish.error ?? "", /grants/);
  assert.ok(Math.abs(finish.spent_usd - (1000 * 1.5 + 1000 * 9) / 1e6) < 1e-9);
  assert.equal(store.reports.length, 1);

  const store2 = new FakeStore();
  let calls = 0;
  const failedReport = await runScanJob(
    job(),
    makeDeps(store2, async (input) => ({ output: output(input.agent), errors: [] }), {
      runPreliminary: async () => {
        calls++;
        throw new Error("model hatası");
      },
    }),
  );
  assert.equal(calls, 2, "bir kez yeniden denendi");
  assert.equal(failedReport.status, "partial");
  assert.match(failedReport.error ?? "", /Ön rapor/);
  assert.equal(store2.reports.length, 0);
});

test("ilk deneme hata verirse 1 kez yeniden denenir; zaman aşımında ajan failed, iş partial", async () => {
  const store = new FakeStore();
  const deps = makeDeps(store, async (input, _d, attempt) => {
    if (input.agent === "market" && attempt === 1) throw new Error("geçici hata");
    if (input.agent === "patents") return new Promise(() => {}); // hiç bitmez
    return { output: output(input.agent), errors: [] };
  });

  const finish = await runScanJob(job(), deps);

  assert.equal(store.statuses().market, "waiting>running>done");
  assert.equal(store.statuses().patents, "waiting>running>failed");
  assert.equal(finish.status, "partial");
  assert.match(finish.error ?? "", /patents/);
});

test("kısmi çıktı partial; geçerli çıktı yoksa failed; hepsi başarısızsa iş failed", async () => {
  const store = new FakeStore();
  const finish = await runScanJob(
    job(),
    makeDeps(store, async (input) => {
      if (input.agent === "market") return { output: { ...output("market"), status: "partial" }, errors: ["not"] };
      return { output: null, errors: ["kaynak yok"] };
    }),
  );
  assert.equal(store.statuses().market, "waiting>running>partial");
  assert.equal(store.statuses().grants, "waiting>running>failed");
  assert.equal(finish.status, "partial");

  const store2 = new FakeStore();
  const allFailed = await runScanJob(
    job(),
    makeDeps(store2, async () => {
      throw new Error("hep hata");
    }),
  );
  assert.equal(allFailed.status, "failed");
});

test("bütçe aşılınca yeniden deneme yapılmaz ve iş partial olur", async () => {
  const store = new FakeStore();
  let competitorAttempts = 0;
  const deps = makeDeps(store, async (input, d) => {
    if (input.agent === "market") {
      // Pahalı çağrı: 0.2 USD (bütçe 0.1)
      d.onUsage({ provider: "google.generative-ai", modelId: "gemini", inputTokens: 0, outputTokens: 22_000 });
      return { output: output("market"), errors: [] };
    }
    if (input.agent === "competitors") {
      competitorAttempts++;
      await new Promise((r) => setTimeout(r, 5)); // market bitsin
      throw new Error("hata");
    }
    return { output: output(input.agent), errors: [] };
  });

  const finish = await runScanJob(job(), deps);

  assert.equal(competitorAttempts, 1);
  assert.equal(finish.status, "partial");
  assert.match(finish.error ?? "", /Bütçe/);
  assert.equal(store.reports.length, 0, "bütçe dolunca ana ajan çalışmaz");
});

test("geçersiz tanım ve desteklenmeyen iş tipi failed olarak kapatılır", async () => {
  const store = new FakeStore({ definition: { title: "eksik" }, locale: "tr" });
  const deps = makeDeps(store, async (input) => ({ output: output(input.agent), errors: [] }));
  assert.equal((await processJob(job(), deps)).status, "failed");
  assert.equal(store.runs.size, 0, "ajan çalıştırılmadı");
  assert.equal((await processJob(job({ type: "deep" }), deps)).status, "failed");
  assert.equal(store.finished.length, 2);
});

test("döngü: takılı işleri kontrol eder, kuyruktaki işi işler, iptalle durur", async () => {
  const store = new FakeStore();
  store.queue.push(job({ id: "a" }), job({ id: "b" }));
  const handled: string[] = [];
  const controller = new AbortController();
  await runLoop({
    store,
    log: silentLog,
    signal: controller.signal,
    pollMs: 5,
    handle: async (j) => {
      handled.push(j.id);
      if (handled.length === 2) setTimeout(() => controller.abort(), 10);
    },
  });
  assert.deepEqual(handled, ["a", "b"]);
  assert.equal(store.staleCalls, 1);
  assert.match(STALE_ERROR, /15 dakika/);
});

test("drain modu: kuyruk boş kalınca çıkar, iş geldikçe boş süre sıfırlanır", async () => {
  const store = new FakeStore();
  store.queue.push(job({ id: "a" }));
  let clock = 0;
  const claim = store.claimNextJob.bind(store);
  // Her claim 10 sn ilerletir; 2. turda kuyruğa yeni iş düşer
  let claims = 0;
  store.claimNextJob = async () => {
    clock += 10_000;
    claims++;
    if (claims === 3) store.queue.push(job({ id: "b" }));
    return claim();
  };
  const handled: string[] = [];
  const controller = new AbortController();
  const done = runLoop({
    store,
    log: silentLog,
    signal: controller.signal,
    pollMs: 1,
    idleExitMs: 30_000,
    maxRuntimeMs: 60 * 60_000,
    now: () => clock,
    handle: async (j) => void handled.push(j.id),
  });
  const timeout = setTimeout(() => controller.abort(), 2_000);
  const exit = await done;
  clearTimeout(timeout);
  assert.equal(exit, "idle", "kendi kendine çıktı");
  assert.deepEqual(handled, ["a", "b"]);
  // b, 3. claim'de (40 sn) işlendi; sonra 30 sn boş: 50, 60, 70 sn → çıkış
  assert.equal(claims, 6);
});

test("drain modu: süre dolunca yeni iş almaz, elindeki işi bitirip çıkar", async () => {
  const store = new FakeStore();
  store.queue.push(job({ id: "a" }), job({ id: "b" }));
  let clock = 0;
  const handled: string[] = [];
  let finishedA = false;
  const exit = await runLoop({
    store,
    log: silentLog,
    signal: new AbortController().signal,
    pollMs: 1,
    idleExitMs: 60_000,
    maxRuntimeMs: 25 * 60_000,
    now: () => clock,
    handle: async (j) => {
      handled.push(j.id);
      // İş sürerken süre sınırı geçer; iş yine de sonuna kadar çalışır
      clock += 30 * 60_000;
      await new Promise((r) => setTimeout(r, 5));
      finishedA = true;
    },
  });
  assert.equal(exit, "max_runtime");
  assert.deepEqual(handled, ["a"]);
  assert.equal(finishedA, true);
  assert.equal(store.queue.length, 1, "b kuyrukta kaldı (laptop ya da sonraki çalıştırma alır)");
});

test("drain modu: veritabanına ulaşılamazsa boş süre sonunda 'unreachable' ile çıkar", async () => {
  const store = new FakeStore();
  let clock = 0;
  store.claimNextJob = async () => {
    clock += 10_000;
    throw new Error("fetch failed");
  };
  const exit = await runLoop({ store, log: silentLog, signal: new AbortController().signal, pollMs: 1, idleExitMs: 30_000, now: () => clock, handle: async () => {} });
  assert.equal(exit, "unreachable");
});

test("drain ayarları: WORKER_MODE yoksa sonsuz döngü, varsa varsayılanlar ve geçersiz değerde varsayılan", () => {
  assert.deepEqual(drainOptions({}), {});
  assert.deepEqual(drainOptions({ WORKER_MODE: "loop", IDLE_EXIT_SECONDS: "5" }), {});
  assert.deepEqual(drainOptions({ WORKER_MODE: "drain" }), { idleExitMs: 60_000, maxRuntimeMs: 25 * 60_000 });
  assert.deepEqual(drainOptions({ WORKER_MODE: "drain", IDLE_EXIT_SECONDS: "90", MAX_RUNTIME_MINUTES: "10" }), {
    idleExitMs: 90_000,
    maxRuntimeMs: 10 * 60_000,
  });
  assert.deepEqual(drainOptions({ WORKER_MODE: "drain", IDLE_EXIT_SECONDS: "abc", MAX_RUNTIME_MINUTES: "-1" }), {
    idleExitMs: 60_000,
    maxRuntimeMs: 25 * 60_000,
  });
});

test("rapor dili: önce işin dili, yoksa profil, o da yoksa tr", () => {
  assert.equal(pickReportLanguage("en", "tr"), "en");
  assert.equal(pickReportLanguage(null, "en"), "en");
  assert.equal(pickReportLanguage(undefined, undefined), "tr");
  assert.equal(pickReportLanguage("de", null), "tr");
});

test("derin iş: tarama çıktısı ajana verilir, en fazla 2 ajan aynı anda, detaylı rapor ve kaynakçası yazılır", async () => {
  const store = new FakeStore();
  store.scanContext = {
    scanJobId: "scan-1",
    outputs: [output("market")],
    preliminary: { summary: "örnek ön rapor" } as PreliminaryReport,
  };
  let running = 0;
  let maxRunning = 0;
  const seen: { agent: AgentName; mode?: string; previous: boolean }[] = [];
  let fullInput: FullReportInput | undefined;
  const reportSource: Source = { ...output("market").sources[0], id: "s1" };
  const fullResult: FullReportResult = {
    report: { sources: [reportSource], sections: [], source_check: { flagged: 0 } } as unknown as FullReport,
    score: { score: 70, band: "good", items: [], weights: SCORE_WEIGHTS },
    errors: [],
  };
  const deps = makeDeps(
    store,
    async (input) => {
      seen.push({ agent: input.agent, mode: input.mode, previous: Boolean(input.previous) });
      running++;
      maxRunning = Math.max(maxRunning, running);
      await new Promise((r) => setTimeout(r, 5));
      running--;
      return { output: { ...output(input.agent), mode: "deep" }, errors: [] };
    },
    {
      runFull: async (input, d) => {
        fullInput = input;
        // Zincirin yedeği yanıtlamış gibi: kullanım yedek modelin adıyla bildirilir
        (d.model as unknown as { onUsage: UsageListener }).onUsage({
          provider: "google.generative-ai",
          modelId: "gemini-3.1-flash-lite",
          inputTokens: 100,
          outputTokens: 100,
        });
        return fullResult;
      },
    },
  );

  const finish = await processJob(job({ type: "deep", budget_usd: 1 }), deps);

  assert.equal(finish.status, "done");
  assert.equal(maxRunning, 2);
  assert.ok(seen.every((s) => s.mode === "deep"));
  assert.deepEqual(
    seen.filter((s) => s.previous).map((s) => s.agent),
    ["market"],
  );
  assert.equal(fullInput?.outputs.length, 4);
  assert.equal(fullInput?.preliminary?.summary, "örnek ön rapor");
  assert.equal(store.fullReports.length, 1);
  assert.deepEqual(store.fullReports[0].models, ["google/gemini-3.1-flash-lite"]);
  assert.equal(scoreBreakdown(store.fullReports[0]).generated_by.models[0], "google/gemini-3.1-flash-lite");
  // Puanlama sürümü ve kullanılan ağırlıklar kayda yazılır (eski kayıtlarda yok: sürüm 1)
  assert.equal(scoreBreakdown(store.fullReports[0]).scoring_version, 2);
  assert.deepEqual(scoreBreakdown(store.fullReports[0]).weights, SCORE_WEIGHTS);
  assert.equal(store.reports.length, 0, "ön rapor yazılmaz");
  assert.deepEqual(
    store.sources.map((s) => s.id),
    ["s1"],
    "sadece raporun kaynakçası",
  );
});

test("derin iş: detaylı rapor üretilemezse partial ve ajan kaynakları yazılır", async () => {
  const store = new FakeStore();
  const deps = makeDeps(store, async (input) => ({ output: output(input.agent), errors: [] }), {
    runFull: async () => {
      throw new Error("örnek hata");
    },
  });
  const finish = await processJob(job({ type: "deep", budget_usd: 1 }), deps);
  assert.equal(finish.status, "partial");
  assert.match(finish.error ?? "", /Detaylı rapor/);
  assert.equal(store.sources.length, 4);
  assert.equal(store.fullReports.length, 0);
});

test("derin iş: yol haritası ve iletişim rapora eklenir; üretilemezse rapor onlarsız yazılır", async () => {
  const reportSource: Source = { ...output("market").sources[0], id: "s1" };
  const fullResult = (): FullReportResult => ({
    report: { sources: [reportSource], sections: [], source_check: { flagged: 0 }, errors: [] } as unknown as FullReport,
    score: { score: 70, band: "good", items: [], weights: SCORE_WEIGHTS },
    errors: [],
  });
  const contactSource: Source = { ...reportSource, id: "s2", url: "https://teknopark.example.com" };

  // Başarılı: plan adımı aramaları sayar, genişletilmiş rapor ve yeni kaynak yazılır
  const store = new FakeStore();
  let planInput: PlanInput | undefined;
  let strategyInput: FullReport | undefined;
  const deps = makeDeps(store, async (input) => ({ output: output(input.agent), errors: [] }), {
    runFull: async () => fullResult(),
    // Kanvas adımı yol haritası eklenmiş raporu alır
    runStrategy: async (input) => {
      strategyInput = input.report;
      return { report: { ...input.report, swot: { strengths: [], weaknesses: [], opportunities: [], threats: [] } }, errors: [] };
    },
    runPlan: async (input, d) => {
      planInput = input;
      await d.search!("örnek sorgu", { maxResults: 4 });
      await d.search!("örnek sorgu 2", { maxResults: 4 });
      const report = {
        ...input.report,
        sources: [...input.report.sources, contactSource],
        roadmap: { phases: [], mvp_features: [], deferred: [] },
      } as unknown as FullReport;
      return { report, errors: ["örnek not"], searches: 2 };
    },
  });
  const finish = await processJob(job({ type: "deep", budget_usd: 1 }), deps);
  assert.equal(finish.status, "done");
  assert.equal(planInput?.outputs.length, 4);
  assert.equal(planInput?.locale, "tr");
  const saved = store.fullReports[0].content as FullReport;
  assert.ok(saved.roadmap);
  assert.ok(saved.swot);
  assert.ok(strategyInput?.roadmap);
  assert.deepEqual(
    store.sources.map((s) => s.id),
    ["s1", "s2"],
  );

  // Hata: rapor yine yazılır, iş done
  const failing = new FakeStore();
  const failDeps = makeDeps(failing, async (input) => ({ output: output(input.agent), errors: [] }), {
    runFull: async () => fullResult(),
    runPlan: async () => {
      throw new Error("örnek plan hatası");
    },
    runStrategy: async () => {
      throw new Error("örnek kanvas hatası");
    },
  });
  const failFinish = await processJob(job({ type: "deep", budget_usd: 1 }), failDeps);
  assert.equal(failFinish.status, "done");
  assert.equal(failing.fullReports.length, 1);
  assert.equal((failing.fullReports[0].content as FullReport).roadmap, undefined);
  assert.equal((failing.fullReports[0].content as FullReport).swot, undefined);
});

test("rapor dili: işin dili (es/ru dahil) profilden önce gelir; geçersizse profil, o da yoksa tr", async () => {
  const { pickReportLanguage } = await import("./store.ts");
  assert.equal(pickReportLanguage("es", "tr"), "es");
  assert.equal(pickReportLanguage("ru", "en"), "ru");
  assert.equal(pickReportLanguage(null, "en"), "en");
  assert.equal(pickReportLanguage("de", "en"), "en");
  assert.equal(pickReportLanguage(undefined, null), "tr");
});

// ---------- Lead ajanı (SRA_LEAD_AGENT) ----------
// Sahte lead modeli: n. çağrıda script[n] (araç çağrıları, "done" ya da "fail"); son adım tekrarlar. Ağ yok.

type LeadCall = { agent: AgentName; focus?: string };
type LeadStep = LeadCall[] | "done" | "fail";
// ÖRNEK lead kullanımı (Haiku fiyatıyla): her model çağrısında bildirilir
const LEAD_USAGE = { provider: "anthropic.messages", modelId: "claude-haiku-5-5", inputTokens: 10_000, outputTokens: 1_000 };

function scriptedLeadModel(script: LeadStep[]) {
  let created = 0;
  let calls = 0;
  const makeLeadModel: ScanJobDeps["makeLeadModel"] = (onUsage) => {
    created++;
    return new MockLanguageModelV4({
      doGenerate: async () => {
        const step = script[Math.min(calls, script.length - 1)];
        calls++;
        onUsage(LEAD_USAGE);
        if (step === "fail") throw new Error("lead model hatası");
        const usage = {
          inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
          outputTokens: { total: 1, text: 1, reasoning: undefined },
        };
        if (step === "done") {
          return { content: [{ type: "text" as const, text: "done" }], finishReason: { unified: "stop" as const, raw: undefined }, usage, warnings: [] };
        }
        return {
          content: step.map((c, i) => ({ type: "tool-call" as const, toolCallId: `c${calls}-${i}`, toolName: "research", input: JSON.stringify(c) })),
          finishReason: { unified: "tool-calls" as const, raw: undefined },
          usage,
          warnings: [],
        };
      },
    }) as unknown as AgentModel;
  };
  return { makeLeadModel, created: () => created, calls: () => calls };
}

const ALL_AT_ONCE: LeadStep[] = [
  [{ agent: "market", focus: "Avrupa\u0000 ikinci el kitap pazarı" }, { agent: "competitors" }, { agent: "patents" }, { agent: "grants", focus: "KOSGEB" }],
  "done",
];

/** Ajanları sayan sahte ajan; aldığı focus'u kaydeder */
function countingAgent() {
  const runs: { agent: AgentName; focus?: string }[] = [];
  const impl: FakeAgent = async (input) => {
    runs.push({ agent: input.agent, focus: input.focus });
    await new Promise((r) => setTimeout(r, 2));
    return { output: output(input.agent), errors: [] };
  };
  return { runs, impl };
}

test("SRA_LEAD_AGENT: sadece \"1\" açar", () => {
  assert.equal(leadAgentFromEnv({ SRA_LEAD_AGENT: "1" }), true);
  for (const value of [undefined, "", "0", "true", "yes", "2"]) assert.equal(leadAgentFromEnv({ SRA_LEAD_AGENT: value }), false, String(value));
});

test("lead kapalı: lead modeli hiç oluşturulmaz, davranış havuzla aynı (focus yok)", async () => {
  const baseline = new FakeStore();
  const a = countingAgent();
  const plain = await runScanJob(job(), makeDeps(baseline, a.impl));

  const store = new FakeStore();
  const b = countingAgent();
  const lead = scriptedLeadModel(ALL_AT_ONCE);
  const finish = await runScanJob(job(), makeDeps(store, b.impl, { leadAgent: false, makeLeadModel: lead.makeLeadModel }));

  assert.equal(lead.created(), 0);
  assert.deepEqual(finish, plain);
  assert.deepEqual(store.statuses(), baseline.statuses());
  assert.deepEqual(b.runs, a.runs, "aynı sıra, focus yok");
  assert.ok(b.runs.every((r) => r.focus === undefined));
  assert.deepEqual(store.spent, baseline.spent);
});

for (const mode of ["scan", "deep"] as const) {
  test(`${mode}: lead açık: 4 ajan bir kez çalışır, focus temizlenip runAgent'a ulaşır, iş done`, async () => {
    const store = new FakeStore();
    const a = countingAgent();
    const lead = scriptedLeadModel(ALL_AT_ONCE);
    const logs: { message: string; fields: Record<string, unknown> }[] = [];
    const log: Logger = { info: (message, fields = {}) => void logs.push({ message, fields }), warn: () => {}, error: () => {} };
    const deps = makeDeps(store, a.impl, {
      log,
      leadAgent: true,
      makeLeadModel: lead.makeLeadModel,
      scanConcurrency: 2,
      runFull: async () => ({ report: { sections: [], sources: [], source_check: { flagged: 0 } } as unknown as FullReport, score: { score: 60, band: "medium", items: [], weights: SCORE_WEIGHTS }, errors: [] }),
    });
    const finish = mode === "scan" ? await runScanJob(job(), deps) : await runDeepJob(job({ type: "deep" }), deps);

    assert.equal(finish.status, "done", finish.error ?? "");
    assert.equal(lead.created(), 1);
    assert.deepEqual(a.runs.map((r) => r.agent).sort(), ["competitors", "grants", "market", "patents"]);
    assert.equal(a.runs.find((r) => r.agent === "market")?.focus, "Avrupa ikinci el kitap pazarı");
    assert.equal(a.runs.find((r) => r.agent === "grants")?.focus, "KOSGEB");
    assert.equal(a.runs.find((r) => r.agent === "patents")?.focus, undefined);
    assert.deepEqual(new Set(Object.values(store.statuses())), new Set(["waiting>running>done"]));
    // Loglarda odak metni değil sadece uzunluğu; fikir metni yok
    const text = JSON.stringify(logs);
    assert.ok(logs.some((l) => l.message === "lead başladı") && logs.some((l) => l.message === "lead bitti"));
    assert.ok(!text.includes("KOSGEB") && !text.includes("Avrupa") && !text.includes(definition.title));
    assert.ok(logs.some((l) => l.message === "lead ajan başlattı" && l.fields.focus_chars === "KOSGEB".length));
  });
}

test("lead hata verirse 4 ajan yine çalışır ve iş done", async () => {
  const store = new FakeStore();
  const a = countingAgent();
  const lead = scriptedLeadModel(["fail"]);
  const errors: unknown[] = [];
  const log: Logger = { info: (m, f) => void (m === "lead bitti" && errors.push(f?.error)), warn: () => {}, error: () => {} };
  const finish = await runScanJob(job(), makeDeps(store, a.impl, { log, leadAgent: true, makeLeadModel: lead.makeLeadModel }));

  assert.equal(finish.status, "done", finish.error ?? "");
  assert.deepEqual(a.runs.map((r) => r.agent).sort(), ["competitors", "grants", "market", "patents"]);
  assert.ok(a.runs.every((r) => r.focus === undefined));
  assert.match(String(errors[0]), /lead model hatası/);
  assert.equal(store.reports.length, 1);
});

test("lead açık: bütçe dolunca yeni ajan başlatılmaz, iş partial", async () => {
  const store = new FakeStore();
  const started: AgentName[] = [];
  const lead = scriptedLeadModel([[{ agent: "market" }], [{ agent: "competitors" }], [{ agent: "patents" }], [{ agent: "grants" }], "done"]);
  const deps = makeDeps(
    store,
    async (input, d) => {
      started.push(input.agent);
      // Pahalı çağrı: 0.2 USD (bütçe 0.1)
      d.onUsage({ provider: "google.generative-ai", modelId: "gemini", inputTokens: 0, outputTokens: 22_000 });
      return { output: output(input.agent), errors: [] };
    },
    { leadAgent: true, makeLeadModel: lead.makeLeadModel, scanConcurrency: 1 },
  );
  const finish = await runScanJob(job(), deps);

  assert.deepEqual(started, ["market"]);
  assert.equal(store.statuses().market, "waiting>running>done");
  for (const agent of ["competitors", "patents", "grants"] as const) assert.equal(store.statuses()[agent], "waiting>failed", agent);
  assert.equal(finish.status, "partial");
  assert.match(finish.error ?? "", /Bütçe/);
  assert.equal(store.reports.length, 0);
});

test("lead açık: lead'in token maliyeti spent_usd'ye eklenir", async () => {
  const run = async (leadAgent: boolean) => {
    const store = new FakeStore();
    const lead = scriptedLeadModel(ALL_AT_ONCE);
    const finish = await runScanJob(
      job({ budget_usd: 1 }),
      makeDeps(store, countingAgent().impl, { leadAgent, makeLeadModel: lead.makeLeadModel }),
    );
    return { finish, store, calls: lead.calls() };
  };
  const off = await run(false);
  const on = await run(true);
  assert.equal(on.calls, 2, "araç çağrısı + done");
  const leadCost = estimateCostUsd(0, [LEAD_USAGE, LEAD_USAGE]);
  assert.ok(leadCost > 0);
  assert.equal(on.finish.status, "done");
  assert.ok(Math.abs(on.finish.spent_usd - (off.finish.spent_usd + leadCost)) < 1e-9, `${on.finish.spent_usd} vs ${off.finish.spent_usd} + ${leadCost}`);
  assert.ok(Math.abs(on.store.spent.at(-1)! - on.finish.spent_usd) < 1e-9, "jobs.spent_usd'ye yazıldı");
});
