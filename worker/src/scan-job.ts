import {
  describeError,
  estimateCostUsd,
  type AgentModel,
  type FallbackListener,
  type PreliminaryDeps,
  type PreliminaryInput,
  type PreliminaryResult,
  type ScanAgentDeps,
  type ScanAgentInput,
  type ScanAgentResult,
  type SearchFn,
  type UsageListener,
  type UsageRecord,
} from "@sra/agents";
import {
  AgentNameSchema,
  IdeaDefinitionSchema,
  type AgentName,
  type AgentOutput,
  type IdeaDefinition,
  type Source,
} from "@sra/shared";
import type { Logger } from "./log.ts";
import { round4, type JobFinish, type JobRow, type JobStore, type RunStatus } from "./store.ts";

// Hızlı tarama işi: 4 ajan paralel (Promise.allSettled). Her ajan:
//   agent_runs: waiting -> running -> done | partial | failed
//   180 sn zaman aşımı, başarısız olursa 1 yeniden deneme (bütçe kaldıysa)
//   aramalar denemeler arasında önbellekte: tekrar denemede Tavily kredisi harcanmaz
// 4 ajan bitince ana ajan (Gemini) ön raporu yazar -> reports (kind "preliminary").
// İş sonu: hepsi başarısız -> failed; bütçe aşıldı, bir ajan başarısız ya da
// ön rapor üretilemedi -> partial; yoksa done. Bütçe ajanlarda dolduysa ana
// ajan çalıştırılmaz (kural 4).

export const SCAN_AGENTS = AgentNameSchema.options;
export const AGENT_TIMEOUT_MS = 180_000;
export const AGENT_RETRIES = 1;

export type ScanJobDeps = {
  store: JobStore;
  log: Logger;
  runAgent: (input: ScanAgentInput, deps: ScanAgentDeps) => Promise<ScanAgentResult>;
  search: SearchFn;
  /** Ajan için model: kullanım (token) ve yedeğe geçiş bildirilir. */
  makeModel: (onUsage: UsageListener, onFallback: FallbackListener) => AgentModel;
  /** Ana ajan (ön rapor) ve onun modeli (getModel("main")). */
  runPreliminary: (input: PreliminaryInput, deps: PreliminaryDeps) => Promise<PreliminaryResult>;
  makeMainModel: (onUsage: UsageListener, onFallback: FallbackListener) => AgentModel;
  agentTimeoutMs?: number;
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

export async function runScanJob(job: JobRow, deps: ScanJobDeps): Promise<JobFinish> {
  const { store, log } = deps;
  const timeoutMs = deps.agentTimeoutMs ?? AGENT_TIMEOUT_MS;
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
  const locale = context.locale === "en" ? "en" : "tr";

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
          deps.runAgent({ agent, definition, locale }, { model, search, signal, now: deps.now }),
        );
        break;
      } catch (error) {
        log.error("ajan denemesi başarısız", error, { job: job.id, agent, attempt, of: 1 + retries });
      }
    }

    const output = result?.output ? { ...result.output, cost_usd: round4(cost()) } : null;
    const status: RunStatus = output ? (output.status === "ok" ? "done" : "partial") : "failed";
    if (output) await store.saveSources(job.id, output.sources);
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

  const settled = await Promise.allSettled(SCAN_AGENTS.map((agent) => runAgent(agent)));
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
  if (budgetHit || agentsSpent >= budget) {
    return { status: "partial", error: `${overBudget(agentsSpent)}; ön rapor üretilmedi`, spent_usd: agentsSpent };
  }

  const preliminary = await runPreliminaryStep(
    {
      job,
      definition,
      locale,
      outputs: summaries.flatMap((s) => (s.output ? [s.output] : [])),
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

export const PRELIMINARY_TIMEOUT_MS = 180_000;

export type PreliminaryStepInput = {
  job: Pick<JobRow, "id" | "idea_version_id">;
  definition: IdeaDefinition;
  locale: "tr" | "en";
  outputs: AgentOutput[];
  missing: AgentName[];
  budget: number;
  /** Ana ajandan önce harcanan */
  spent: number;
};

export type PreliminaryStepDeps = Pick<
  ScanJobDeps,
  "store" | "log" | "runPreliminary" | "makeMainModel" | "agentTimeoutMs" | "retries"
>;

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
  const model = deps.makeMainModel(
    (u) => usage.push(u),
    (error, primary, fallback) =>
      log.warn("ana ajan modeli yedeğe geçti", {
        job: job.id,
        from: `${primary.provider}/${primary.modelId}`,
        to: `${fallback.provider}/${fallback.modelId}`,
        error: describeError(error),
      }),
  );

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
    try {
      await store.saveReport({
        job_id: job.id,
        idea_version_id: job.idea_version_id,
        score: result.score,
        content: result.report,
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
    models: usage.map((u) => u.modelId),
    score: result?.score.score,
    band: result?.score.band,
    recommendation: result?.report.recommendation,
    notes: result?.errors.length ? result.errors : undefined,
  });
  return { ok: Boolean(result), cost_usd: cost(), result };
}
