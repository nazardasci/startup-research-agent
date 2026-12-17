import type { ReportLanguage } from "@sra/shared";
import {
  checkPlausibility,
  describeError,
  estimateCostUsd,
  PLAUSIBILITY_MODEL_TIMEOUT_MS,
  type AgentModel,
  type FallbackListener,
  type FullReportDeps,
  type FullReportInput,
  type FullReportResult,
  type PlanDeps,
  type PlanInput,
  type PlanResult,
  type PreliminaryDeps,
  type PreliminaryInput,
  type PreliminaryResult,
  type RetryListener,
  type ScanAgentDeps,
  type ScanAgentInput,
  type ScanAgentResult,
  type SearchFn,
  type StrategyDeps,
  type StrategyInput,
  type StrategyResult,
  type UsageListener,
  type UsageRecord,
} from "@sra/agents";
import {
  AgentNameSchema,
  IdeaDefinitionSchema,
  type AgentName,
  type AgentOutput,
  type FullReport,
  type IdeaDefinition,
  type Plausibility,
  type PreliminaryReport,
  type Source,
} from "@sra/shared";
import type { Logger } from "./log.ts";
import { pickReportLanguage, round4, type JobFinish, type JobRow, type JobStore, type RunStatus } from "./store.ts";

// Hızlı tarama işi: 4 ajan, aynı anda en fazla scanConcurrency (SRA_SCAN_CONCURRENCY,
// varsayılan 2; Groq dakikalık token sınırı). SRA_AGENT_MODELS ile ajanlar farklı
// Groq modellerine dağıtılırsa (modelKey) aynı modeldeki ajanlar sırayla, farklı
// modeldekiler paralel çalışır; varsayılan üst sınır 3. Her ajan:
//   agent_runs: waiting -> running -> done | partial | failed
//   180 sn zaman aşımı, başarısız olursa 1 yeniden deneme (bütçe kaldıysa)
//   aramalar denemeler arasında önbellekte: tekrar denemede Tavily kredisi harcanmaz
// 4 ajan bitince ana ajan (Gemini) ön raporu yazar -> reports (kind "preliminary").
// İş sonu: hepsi başarısız -> failed; bütçe aşıldı, bir ajan başarısız ya da
// ön rapor üretilemedi -> partial; yoksa done. Bütçe ajanlarda dolduysa ana
// ajan çalıştırılmaz (kural 4).
//
// Derin araştırma işi (deep, "Kabul et"): aynı akış, farklar:
//   - girdi: aynı versiyonun son tarama işinin ajan çıktıları ve ön raporu
//   - ajan başına 4 arama (maxResults 5), aynı anda 2 ajan (Groq dakika sınırı)
//   - ana ajan detaylı raporu (FullReport) yazar -> reports (kind "full");
//     raporun kaynakçası (s1, s2...) sources tablosuna yazılır
//   - bütçe sınırı işin budget_usd'si (web: 1 USD), aynı şekilde uygulanır
//
// Rakam makullük kontrolü (ön rapor ve detaylı rapor, kaydedilmeden hemen önce):
// kurallar koddadır (ücretsiz, her zaman çalışır); sadece şüpheli rakamlar ucuz
// modelle (makeCheckModel, getModel("fast")) gözden geçirilir. Tahmini maliyet
// kalan bütçeyi aşacaksa model adımı atlanır ve loglanır. Kontrol puanı değiştirmez;
// hata verirse rapor kontrolsüz yazılır (rapor hiçbir zaman bu yüzden kaybolmaz).

export const SCAN_AGENTS = AgentNameSchema.options;
export const AGENT_TIMEOUT_MS = 180_000;
export const AGENT_RETRIES = 1;
export const DEEP_AGENT_TIMEOUT_MS = 240_000;
/** Derinde aynı anda çalışan ajan sayısı (Groq'un dakikalık token sınırı) */
export const DEEP_CONCURRENCY = 2;
/** Taramada aynı anda çalışan ajan sayısı (varsayılan; SRA_SCAN_CONCURRENCY ile değişir) */
export const DEFAULT_SCAN_CONCURRENCY = 2;
/** SRA_AGENT_MODELS varken varsayılan: aynı modeldeki ajanlar zaten sırayla çalışır */
export const DEFAULT_SPLIT_SCAN_CONCURRENCY = 3;

/**
 * SRA_SCAN_CONCURRENCY: 1..ajan sayısı arası tam sayı; geçersizse varsayılan
 * (ajan başına model eşlemesi varsa DEFAULT_SPLIT_SCAN_CONCURRENCY).
 */
export function scanConcurrencyFromEnv(env: NodeJS.ProcessEnv, agentModels = false): number {
  const fallback = agentModels ? DEFAULT_SPLIT_SCAN_CONCURRENCY : DEFAULT_SCAN_CONCURRENCY;
  const n = Number(env.SRA_SCAN_CONCURRENCY?.trim());
  if (!env.SRA_SCAN_CONCURRENCY?.trim() || !Number.isInteger(n) || n < 1) return fallback;
  return Math.min(n, SCAN_AGENTS.length);
}

/** İşin sahibine göre seçilen model fabrikaları (Claude izin listesi) */
export type OwnerModels = {
  provider: string;
  reason: string;
  deps: Pick<ScanJobDeps, "makeModel" | "makeMainModel" | "makeCheckModel">;
};

export type ScanJobDeps = {
  /**
   * İşin sahibine göre model fabrikaları (SRA_CLAUDE_USER_IDS). Verilmezse
   * makeModel/makeMainModel/makeCheckModel aynen kullanılır.
   */
  modelsForOwner?: (ownerId: string | null) => OwnerModels;
  store: JobStore;
  log: Logger;
  runAgent: (input: ScanAgentInput, deps: ScanAgentDeps) => Promise<ScanAgentResult>;
  search: SearchFn;
  /** Ajan için model: kullanım (token) ve yedeğe geçiş bildirilir. */
  makeModel: (onUsage: UsageListener, onFallback: FallbackListener, agent: AgentName) => AgentModel;
  /**
   * Ajanın modeli (SRA_AGENT_MODELS varsa). Verilirse aynı modeldeki iki ajan
   * aynı anda çalışmaz; farklı modeldekiler paralel (üst sınır yine concurrency).
   * Verilmezse eski davranış: sadece concurrency sınırı.
   */
  modelKey?: (agent: AgentName) => string;
  /** Ana ajan (ön rapor) ve onun modeli (getModel("main")). */
  runPreliminary: (input: PreliminaryInput, deps: PreliminaryDeps) => Promise<PreliminaryResult>;
  /** onRetry: yedek zincirinde aynı modelle yeniden deneme (loglanır) */
  makeMainModel: (onUsage: UsageListener, onFallback: FallbackListener, onRetry?: RetryListener) => AgentModel;
  /** Rakam makullük kontrolünün ucuz modeli (getModel("fast")); yoksa sadece kurallar çalışır */
  makeCheckModel?: (onUsage: UsageListener, onFallback: FallbackListener) => AgentModel;
  /** Derin araştırmanın ana ajanı (detaylı rapor) */
  runFull?: (input: FullReportInput, deps: FullReportDeps) => Promise<FullReportResult>;
  /** Detaylı rapora yol haritası ve iletişim bölümleri (ana ajandan sonra; yoksa atlanır) */
  runPlan?: (input: PlanInput, deps: PlanDeps) => Promise<PlanResult>;
  /** Detaylı rapora iş modeli kanvası ve SWOT (yol haritasından sonra; yoksa atlanır) */
  runStrategy?: (input: StrategyInput, deps: StrategyDeps) => Promise<StrategyResult>;
  agentTimeoutMs?: number;
  /** Taramada aynı anda çalışan ajan sayısı (varsayılan DEFAULT_SCAN_CONCURRENCY) */
  scanConcurrency?: number;
  /** Detaylı rapor yeniden denenmeden önce bekleme (varsayılan FULL_RETRY_DELAY_MS) */
  retryDelayMs?: number;
  retries?: number;
  now?: () => Date;
};

type AgentSummary = { agent: AgentName; status: RunStatus; output: AgentOutput | null };

class TimeoutError extends Error {
  constructor(ms: number) {
    super(`${ms / 1000} sn zaman aşımı`);
    this.name = "TimeoutError";
  }
}

/** Promise süre içinde bitmezse reddedilir ve signal iptal edilir. */
async function withTimeout<T>(ms: number, task: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      const error = new TimeoutError(ms);
      controller.abort(error);
      reject(error);
    }, ms);
  });
  try {
    return await Promise.race([task(controller.signal), timeout]);
  } finally {
    clearTimeout(timer);
  }
}

/** Sırayla en fazla `limit` görevi aynı anda çalıştırır (sonuçlar girdi sırasında) */
async function pool<T, R>(items: readonly T[], limit: number, task: (item: T) => Promise<R>): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      try {
        results[i] = { status: "fulfilled", value: await task(items[i]) };
      } catch (reason) {
        results[i] = { status: "rejected", reason };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/**
 * pool gibi, ama aynı anahtarlı (aynı modeldeki) iki görev aynı anda çalışmaz.
 * Sıra korunur: boşta olan anahtarlardan girdi sırasında ilk bekleyen başlar.
 */
export function poolByKey<T, R>(
  items: readonly T[],
  limit: number,
  keyOf: (item: T) => string,
  task: (item: T) => Promise<R>,
): Promise<PromiseSettledResult<R>[]> {
  const results: PromiseSettledResult<R>[] = new Array(items.length);
  const pending = items.map((_, i) => i);
  const busy = new Set<string>();
  let running = 0;
  return new Promise((resolve) => {
    const launch = () => {
      if (pending.length === 0 && running === 0) return resolve(results);
      for (let j = 0; j < pending.length && running < limit; ) {
        const i = pending[j];
        const key = keyOf(items[i]);
        if (busy.has(key)) {
          j++;
          continue;
        }
        pending.splice(j, 1);
        busy.add(key);
        running++;
        Promise.resolve()
          .then(() => task(items[i]))
          .then(
            (value) => void (results[i] = { status: "fulfilled", value }),
            (reason) => void (results[i] = { status: "rejected", reason }),
          )
          .finally(() => {
            busy.delete(key);
            running--;
            launch();
          });
      }
    };
    launch();
  });
}

export function runScanJob(job: JobRow, deps: ScanJobDeps): Promise<JobFinish> {
  return runResearchJob(job, deps, "scan");
}

export function runDeepJob(job: JobRow, deps: ScanJobDeps): Promise<JobFinish> {
  return runResearchJob(job, deps, "deep");
}

async function runResearchJob(job: JobRow, deps: ScanJobDeps, mode: "scan" | "deep"): Promise<JobFinish> {
  const { store, log } = deps;
  const timeoutMs = deps.agentTimeoutMs ?? (mode === "deep" ? DEEP_AGENT_TIMEOUT_MS : AGENT_TIMEOUT_MS);
  const retries = deps.retries ?? AGENT_RETRIES;
  const budget = Number(job.budget_usd);
  const startingSpent = Number(job.spent_usd) || 0;

  const context = await store.loadJobContext(job);
  const parsed = IdeaDefinitionSchema.safeParse(context.definition);
  if (!parsed.success) {
    log.warn("geçersiz fikir tanımı", { job: job.id, issues: parsed.error.issues.length });
    return { status: "failed", error: "Fikir tanımı geçersiz", spent_usd: startingSpent };
  }
  const definition = parsed.data;
  const locale = pickReportLanguage(context.locale, null);
  if (mode === "deep" && !deps.runFull) {
    return { status: "failed", error: "Detaylı rapor ajanı tanımlı değil", spent_usd: startingSpent };
  }
  // Derin: tarama bulguları ve ön rapor girdi (tarama yoksa ajanlar sıfırdan araştırır)
  const scanContext = mode === "deep" ? await store.loadScanContext(job.idea_version_id) : null;
  if (scanContext) {
    log.info("derin araştırma girdisi", {
      job: job.id,
      scan_job: scanContext.scanJobId,
      scan_outputs: scanContext.outputs.length,
      preliminary: Boolean(scanContext.preliminary),
    });
  }

  await store.initAgentRuns(job.id, SCAN_AGENTS);

  // Ajanların o ana kadarki maliyeti (bütçe kontrolü için ortak)
  const agentCosts = new Map<AgentName, () => number>();
  const totalSpent = () => startingSpent + [...agentCosts.values()].reduce((sum, cost) => sum + cost(), 0);
  let budgetHit = false;

  async function runAgent(agent: AgentName): Promise<AgentSummary> {
    const started = Date.now();
    let credits = 0;
    const usage: UsageRecord[] = [];
    const cost = () => estimateCostUsd(credits, usage);
    agentCosts.set(agent, cost);

    // Aynı sorgu ikinci denemede tekrar Tavily'ye gitmez
    const cache = new Map<string, Promise<Source[]>>();
    const search: SearchFn = (query, options) => {
      const key = JSON.stringify([query, options]);
      let pending = cache.get(key);
      if (!pending) {
        pending = deps.search(query, options).then((sources) => {
          credits++;
          return sources;
        });
        pending.catch(() => cache.delete(key));
        cache.set(key, pending);
      }
      return pending;
    };
    const model = deps.makeModel(
      (u) => usage.push(u),
      (error, primary, fallback) =>
        log.warn("model yedeğe geçti", {
          job: job.id,
          agent,
          from: `${primary.provider}/${primary.modelId}`,
          to: `${fallback.provider}/${fallback.modelId}`,
          error: describeError(error),
        }),
      agent,
    );

    await store.updateAgentRun(job.id, agent, { status: "running" });

    let result: ScanAgentResult | null = null;
    for (let attempt = 1; attempt <= 1 + retries; attempt++) {
      if (attempt > 1 && totalSpent() >= budget) {
        budgetHit = true;
        log.warn("bütçe doldu, yeniden deneme yapılmadı", { job: job.id, agent, spent: round4(totalSpent()), budget });
        break;
      }
      try {
        result = await withTimeout(timeoutMs, (signal) =>
          deps.runAgent(
            {
              agent,
              definition,
              locale,
              mode,
              previous: scanContext?.outputs.find((o) => o.agent === agent) ?? null,
            },
            { model, search, signal, now: deps.now },
          ),
        );
        break;
      } catch (error) {
        log.error("ajan denemesi başarısız", error, { job: job.id, agent, attempt, of: 1 + retries });
      }
    }

    const output = result?.output ? { ...result.output, cost_usd: round4(cost()) } : null;
    const status: RunStatus = output ? (output.status === "ok" ? "done" : "partial") : "failed";
    // Derinde kaynaklar raporun kaynakçasıyla (s1, s2...) yazılır
    if (output && mode === "scan") await store.saveSources(job.id, output.sources);
    const duration = Math.round((Date.now() - started) / 10) / 100;
    await store.updateAgentRun(job.id, agent, {
      status,
      output,
      cost_usd: round4(cost()),
      duration_s: duration,
    });
    await store.updateSpent(job.id, totalSpent());

    log.info("ajan bitti", {
      job: job.id,
      agent,
      status,
      duration_s: duration,
      cost_usd: round4(cost()),
      searches: credits,
      models: usage.map((u) => u.modelId),
      findings: output?.findings.length ?? 0,
      rows: output?.table?.length ?? 0,
      sources: output?.sources.length ?? 0,
      notes: result?.errors.length ? result.errors : undefined,
    });
    return { agent, status, output };
  }

  const limit = mode === "deep" ? DEEP_CONCURRENCY : (deps.scanConcurrency ?? DEFAULT_SCAN_CONCURRENCY);
  const settled = deps.modelKey
    ? await poolByKey(SCAN_AGENTS, limit, deps.modelKey, runAgent)
    : await pool(SCAN_AGENTS, limit, runAgent);
  const summaries: AgentSummary[] = settled.map((r, i) => {
    if (r.status === "fulfilled") return r.value;
    log.error("ajan kaydı yazılamadı", r.reason, { job: job.id, agent: SCAN_AGENTS[i] });
    return { agent: SCAN_AGENTS[i], status: "failed", output: null };
  });

  const agentsSpent = totalSpent();
  const failed = summaries.filter((s) => s.status === "failed" || !s.output).map((s) => s.agent);
  const overBudget = (spent: number) => `Bütçe sınırı aşıldı (${round4(spent)} / ${budget} USD)`;

  if (failed.length === SCAN_AGENTS.length) {
    return { status: "failed", error: "Tüm ajanlar başarısız oldu", spent_usd: agentsSpent };
  }
  const outputs = summaries.flatMap((s) => (s.output ? [s.output] : []));
  if (budgetHit || agentsSpent >= budget) {
    if (mode === "deep") await saveAgentSources(store, job.id, outputs);
    const what = mode === "deep" ? "detaylı rapor" : "ön rapor";
    return { status: "partial", error: `${overBudget(agentsSpent)}; ${what} üretilmedi`, spent_usd: agentsSpent };
  }

  if (mode === "deep") {
    const full = await runFullStep(
      { job, definition, locale, outputs, missing: failed, preliminary: scanContext?.preliminary ?? null, budget, spent: agentsSpent },
      deps,
    );
    const spent = agentsSpent + full.cost_usd;
    await store.updateSpent(job.id, spent);
    if (!full.ok) return { status: "partial", error: "Detaylı rapor üretilemedi", spent_usd: spent };
    if (spent > budget) return { status: "partial", error: overBudget(spent), spent_usd: spent };
    if (failed.length) return { status: "partial", error: `Başarısız ajanlar: ${failed.join(", ")}`, spent_usd: spent };
    return { status: "done", error: null, spent_usd: spent };
  }

  const preliminary = await runPreliminaryStep(
    {
      job,
      definition,
      locale,
      outputs,
      missing: failed,
      budget,
      spent: agentsSpent,
    },
    deps,
  );
  const spent = agentsSpent + preliminary.cost_usd;
  await store.updateSpent(job.id, spent);

  if (!preliminary.ok) return { status: "partial", error: "Ön rapor üretilemedi", spent_usd: spent };
  if (spent > budget) return { status: "partial", error: overBudget(spent), spent_usd: spent };
  if (failed.length) {
    return { status: "partial", error: `Başarısız ajanlar: ${failed.join(", ")}`, spent_usd: spent };
  }
  return { status: "done", error: null, spent_usd: spent };
}

// Ana ajan yedek zinciriyle çalışır (flash -> flash-lite -> Groq, her birinde
// yeniden deneme ve bekleme); süre sınırları bunu kapsayacak kadar uzun.
export const PRELIMINARY_TIMEOUT_MS = 480_000;

/** Raporu gerçekten yazan modeller (sırayla, tekrarsız): log ve reports kaydı için */
export function modelsUsed(usage: UsageRecord[]): string[] {
  return [...new Set(usage.map((u) => `${u.provider.split(".")[0]}/${u.modelId}`))];
}

/** Ana ajan modeli: yedeğe geçiş ve yeniden denemeler loglanır */
function mainModel(
  deps: Pick<ScanJobDeps, "makeMainModel" | "log">,
  jobId: string,
  label: string,
  usage: UsageRecord[],
): AgentModel {
  return deps.makeMainModel(
    (u) => usage.push(u),
    (error, primary, fallback) =>
      deps.log.warn(`${label} modeli yedeğe geçti`, {
        job: jobId,
        from: `${primary.provider}/${primary.modelId}`,
        to: `${fallback.provider}/${fallback.modelId}`,
        error: describeError(error),
      }),
    (error, model, attempt, delayMs) =>
      deps.log.warn(`${label} modeli yeniden deneniyor`, {
        job: jobId,
        model: `${model.provider}/${model.modelId}`,
        attempt,
        wait_s: Math.round(delayMs / 1000),
        error: describeError(error).message.slice(0, 160),
      }),
  );
}

export type PreliminaryStepInput = {
  job: Pick<JobRow, "id" | "idea_version_id">;
  definition: IdeaDefinition;
  locale: ReportLanguage;
  outputs: AgentOutput[];
  missing: AgentName[];
  budget: number;
  /** Ana ajandan önce harcanan */
  spent: number;
};

export type PreliminaryStepDeps = Pick<
  ScanJobDeps,
  "store" | "log" | "runPreliminary" | "makeMainModel" | "makeCheckModel" | "agentTimeoutMs" | "retries"
>;

type PlausibilityStepContext = {
  job: Pick<JobRow, "id">;
  definition: IdeaDefinition;
  locale: ReportLanguage;
  outputs: AgentOutput[];
  /** Kalan bütçe (USD): işin bütçesi − (önceki harcama + bu adımın şimdiye kadarki maliyeti) */
  remainingUsd: number;
  usage: UsageRecord[];
};

/**
 * Rapora rakam makullük kontrolünü ekler. Model kullanımı adımın usage
 * listesine yazılır (maliyete dahil). Hata olursa rapor olduğu gibi döner.
 */
export async function runPlausibilityStep<T extends PreliminaryReport | FullReport>(
  report: T,
  context: PlausibilityStepContext,
  deps: Pick<ScanJobDeps, "log" | "makeCheckModel">,
): Promise<T> {
  const { log } = deps;
  const { job } = context;
  const started = Date.now();
  const model = deps.makeCheckModel?.(
    (u) => context.usage.push(u),
    (error, primary, fallback) =>
      log.warn("makullük kontrolü modeli yedeğe geçti", {
        job: job.id,
        from: `${primary.provider}/${primary.modelId}`,
        to: `${fallback.provider}/${fallback.modelId}`,
        error: describeError(error),
      }),
  );
  const input = {
    report,
    sources: report.sources,
    corpus: context.outputs.flatMap((o) => o.sources),
    locale: context.locale,
    geography: context.definition.geography,
  };
  const remainingBudgetUsd = Math.max(0, context.remainingUsd);
  try {
    let result;
    try {
      result = await withTimeout(PLAUSIBILITY_MODEL_TIMEOUT_MS, (signal) => checkPlausibility(input, { model, remainingBudgetUsd, signal }));
    } catch (error) {
      // Süre aşımı: model sonucu yok, kurallar yine yazılır
      log.error("makullük kontrolü modeli süre aşımı", error, { job: job.id });
      const rules = await checkPlausibility(input, { remainingBudgetUsd });
      result = { ...rules, plausibility: { ...rules.plausibility, model_step: "failed" as const } };
    }
    const plausibility: Plausibility = result.plausibility;
    if (plausibility.model_step === "skipped_budget") {
      log.warn("bütçe: makullük kontrolünün model adımı atlandı (sadece kurallar)", {
        job: job.id,
        estimate_usd: round4(result.modelEstimateUsd),
        remaining_usd: round4(remainingBudgetUsd),
      });
    }
    if (result.modelError) log.error("makullük kontrolü modeli başarısız (sadece kurallar)", result.modelError, { job: job.id });
    log.info("makullük kontrolü bitti", {
      job: job.id,
      claims: plausibility.claims.length,
      flagged: plausibility.flagged,
      reviewed: result.reviewed,
      model_step: plausibility.model_step,
      duration_s: Math.round((Date.now() - started) / 100) / 10,
    });
    return { ...report, plausibility };
  } catch (error) {
    log.error("makullük kontrolü yapılamadı; rapor kontrolsüz yazılıyor", error, { job: job.id });
    return report;
  }
}

/**
 * Ana ajanı çalıştırır ve ön raporu yazar. Hata olursa bütçe kaldıysa bir kez
 * yeniden dener. Worker'da ve scripts/preliminary.ts'te kullanılır.
 */
export async function runPreliminaryStep(
  input: PreliminaryStepInput,
  deps: PreliminaryStepDeps,
): Promise<{ ok: boolean; cost_usd: number; result?: PreliminaryResult }> {
  const { store, log } = deps;
  const { job } = input;
  const timeoutMs = deps.agentTimeoutMs ?? PRELIMINARY_TIMEOUT_MS;
  const retries = deps.retries ?? AGENT_RETRIES;
  const started = Date.now();
  const usage: UsageRecord[] = [];
  const cost = () => estimateCostUsd(0, usage);
  const model = mainModel(deps, job.id, "ana ajan", usage);

  let result: PreliminaryResult | undefined;
  for (let attempt = 1; attempt <= 1 + retries; attempt++) {
    if (attempt > 1 && input.spent + cost() >= input.budget) {
      log.warn("bütçe doldu, ana ajan yeniden denenmedi", { job: job.id, spent: round4(input.spent + cost()) });
      break;
    }
    try {
      result = await withTimeout(timeoutMs, (signal) =>
        deps.runPreliminary(
          { definition: input.definition, outputs: input.outputs, missing: input.missing, locale: input.locale },
          { model, signal },
        ),
      );
      break;
    } catch (error) {
      log.error("ana ajan denemesi başarısız", error, { job: job.id, attempt, of: 1 + retries });
    }
  }

  if (result) {
    const report = await runPlausibilityStep(
      result.report,
      { ...input, remainingUsd: input.budget - (input.spent + cost()), usage },
      deps,
    );
    result = { ...result, report };
    try {
      await store.saveReport({
        job_id: job.id,
        idea_version_id: job.idea_version_id,
        score: result.score,
        content: result.report,
        models: modelsUsed(usage),
      });
    } catch (error) {
      log.error("ön rapor yazılamadı", error, { job: job.id });
      result = undefined;
    }
  }

  log.info("ana ajan bitti", {
    job: job.id,
    ok: Boolean(result),
    duration_s: Math.round((Date.now() - started) / 100) / 10,
    cost_usd: round4(cost()),
    models: modelsUsed(usage),
    calls: usage.length,
    score: result?.score.score,
    band: result?.score.band,
    recommendation: result?.report.recommendation,
    notes: result?.errors.length ? result.errors : undefined,
    plausibility_flagged: result?.report.plausibility?.flagged,
  });
  return { ok: Boolean(result), cost_usd: cost(), result };
}

/** Rapor üretilemezse ajanların kaynakları yine de sources tablosuna yazılır */
async function saveAgentSources(store: JobStore, jobId: string, outputs: AgentOutput[]) {
  const seen = new Set<string>();
  const sources = outputs.flatMap((o) => o.sources).filter((s) => !seen.has(s.id) && seen.add(s.id));
  await store.saveSources(jobId, sources);
}

export const FULL_TIMEOUT_MS = 900_000;
/** Yol haritası + iletişim (2 model çağrısı, 6 arama) */
export const PLAN_TIMEOUT_MS = 480_000;
/** Kanvas + SWOT (1 model çağrısı) */
export const STRATEGY_TIMEOUT_MS = 300_000;
/** Detaylı rapor yeniden denenmeden önce beklenir (Gemini 503 "high demand" geçici) */
export const FULL_RETRY_DELAY_MS = 30_000;

export type FullStepInput = Omit<PreliminaryStepInput, "outputs" | "missing"> & {
  outputs: AgentOutput[];
  missing: AgentName[];
  preliminary: PreliminaryReport | null;
};

/**
 * Ana ajanı (detaylı rapor) çalıştırır, raporu ve kaynakçasını yazar. Hata
 * olursa bütçe kaldıysa bir kez yeniden dener.
 */
export async function runFullStep(
  input: FullStepInput,
  deps: Pick<
    ScanJobDeps,
    "store" | "log" | "runFull" | "runPlan" | "runStrategy" | "search" | "makeMainModel" | "makeCheckModel" | "retries" | "retryDelayMs"
  >,
): Promise<{ ok: boolean; cost_usd: number; result?: FullReportResult }> {
  const { store, log, runFull } = deps;
  const { job } = input;
  const retries = deps.retries ?? AGENT_RETRIES;
  const started = Date.now();
  const usage: UsageRecord[] = [];
  let credits = 0;
  const cost = () => estimateCostUsd(credits, usage);
  if (!runFull) throw new Error("runFull tanımlı değil");
  const model = mainModel(deps, job.id, "detaylı rapor", usage);

  let result: FullReportResult | undefined;
  if (input.outputs.length) {
    for (let attempt = 1; attempt <= 1 + retries; attempt++) {
      if (attempt > 1 && input.spent + cost() >= input.budget) {
        log.warn("bütçe doldu, detaylı rapor yeniden denenmedi", { job: job.id, spent: round4(input.spent + cost()) });
        break;
      }
      if (attempt > 1) await new Promise((r) => setTimeout(r, deps.retryDelayMs ?? FULL_RETRY_DELAY_MS));
      try {
        result = await withTimeout(FULL_TIMEOUT_MS, (signal) =>
          runFull(
            {
              definition: input.definition,
              outputs: input.outputs,
              missing: input.missing,
              locale: input.locale,
              preliminary: input.preliminary,
            },
            { model, signal },
          ),
        );
        break;
      } catch (error) {
        log.error("detaylı rapor denemesi başarısız", error, { job: job.id, attempt, of: 1 + retries });
      }
    }
  }

  // Ek bölümler: yol haritası ve iletişim. Başarısız olursa rapor onlarsız yazılır.
  let plan: PlanResult | undefined;
  if (result && deps.runPlan) {
    const runPlan = deps.runPlan;
    const search: SearchFn = (query, options) => {
      credits++;
      return deps.search(query, options);
    };
    if (input.spent + cost() >= input.budget) {
      log.warn("bütçe doldu, yol haritası ve iletişim bölümleri üretilmedi", { job: job.id });
    } else {
      const report = result.report;
      try {
        plan = await withTimeout(PLAN_TIMEOUT_MS, (signal) =>
          runPlan({ definition: input.definition, outputs: input.outputs, report, locale: input.locale }, { model, search, signal }),
        );
        result = { ...result, report: plan.report, errors: [...result.errors, ...plan.errors] };
      } catch (error) {
        log.error("yol haritası ve iletişim bölümleri üretilemedi", error, { job: job.id });
      }
    }
  }

  // Ek bölümler: iş modeli kanvası ve SWOT. Başarısız olursa rapor onlarsız yazılır.
  if (result && deps.runStrategy) {
    const runStrategy = deps.runStrategy;
    if (input.spent + cost() >= input.budget) {
      log.warn("bütçe doldu, kanvas ve SWOT bölümleri üretilmedi", { job: job.id });
    } else {
      const report = result.report;
      try {
        const strategy = await withTimeout(STRATEGY_TIMEOUT_MS, (signal) =>
          runStrategy({ definition: input.definition, outputs: input.outputs, report, locale: input.locale }, { model, signal }),
        );
        result = { ...result, report: strategy.report, errors: [...result.errors, ...strategy.errors] };
      } catch (error) {
        log.error("kanvas ve SWOT bölümleri üretilemedi", error, { job: job.id });
      }
    }
  }

  // Rakam makullük kontrolü: tüm bölümler hazır, kaydetmeden önce
  if (result) {
    const report = await runPlausibilityStep(
      result.report,
      { ...input, remainingUsd: input.budget - (input.spent + cost()), usage },
      deps,
    );
    result = { ...result, report };
  }

  try {
    if (result) {
      await store.saveSources(job.id, result.report.sources);
      await store.saveFullReport({
        job_id: job.id,
        idea_version_id: job.idea_version_id,
        score: result.score,
        content: result.report,
        models: modelsUsed(usage),
      });
    } else {
      await saveAgentSources(store, job.id, input.outputs);
    }
  } catch (error) {
    log.error("detaylı rapor yazılamadı", error, { job: job.id });
    result = undefined;
  }

  log.info("detaylı rapor bitti", {
    job: job.id,
    ok: Boolean(result),
    duration_s: Math.round((Date.now() - started) / 100) / 10,
    cost_usd: round4(cost()),
    models: modelsUsed(usage),
    calls: usage.length,
    score: result?.score.score,
    sections: result?.report.sections.length,
    sources: result?.report.sources.length,
    flagged: result?.report.source_check.flagged,
    roadmap: result ? Boolean(result.report.roadmap) : undefined,
    institutions: result?.report.contacts?.institutions.length,
    roles: result?.report.contacts?.roles.length,
    canvas: result ? Boolean(result.report.canvas) : undefined,
    swot: result ? Boolean(result.report.swot) : undefined,
    plausibility_flagged: result?.report.plausibility?.flagged,
    searches: plan?.searches,
    notes: result?.errors.length ? result.errors : undefined,
  });
  return { ok: Boolean(result), cost_usd: cost(), result };
}
