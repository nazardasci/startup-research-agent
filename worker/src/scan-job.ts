import {
  describeError,
  estimateCostUsd,
  type AgentModel,
  type FallbackListener,
  type ScanAgentDeps,
  type ScanAgentInput,
  type ScanAgentResult,
  type SearchFn,
  type UsageListener,
  type UsageRecord,
} from "@sra/agents";
import { AgentNameSchema, IdeaDefinitionSchema, type AgentName, type Source } from "@sra/shared";
import type { Logger } from "./log.ts";
import { round4, type JobFinish, type JobRow, type JobStore, type RunStatus } from "./store.ts";

// Hızlı tarama işi: 4 ajan paralel (Promise.allSettled). Her ajan:
//   agent_runs: waiting -> running -> done | partial | failed
//   180 sn zaman aşımı, başarısız olursa 1 yeniden deneme (bütçe kaldıysa)
//   aramalar denemeler arasında önbellekte: tekrar denemede Tavily kredisi harcanmaz
// İş sonu: hepsi başarısız -> failed; bütçe aşıldı ya da bir ajan başarısız -> partial;
// yoksa done. Ön rapor bir sonraki aşamada eklenecek.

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
  agentTimeoutMs?: number;
  retries?: number;
  now?: () => Date;
};

type AgentSummary = { agent: AgentName; status: RunStatus };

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
    return { agent, status };
  }

  const settled = await Promise.allSettled(SCAN_AGENTS.map((agent) => runAgent(agent)));
  const summaries: AgentSummary[] = settled.map((r, i) => {
    if (r.status === "fulfilled") return r.value;
    log.error("ajan kaydı yazılamadı", r.reason, { job: job.id, agent: SCAN_AGENTS[i] });
    return { agent: SCAN_AGENTS[i], status: "failed" };
  });

  const spent = totalSpent();
  const failed = summaries.filter((s) => s.status === "failed").map((s) => s.agent);
  if (spent > budget) budgetHit = true;

  if (failed.length === SCAN_AGENTS.length) {
    return { status: "failed", error: "Tüm ajanlar başarısız oldu", spent_usd: spent };
  }
  if (budgetHit) {
    return { status: "partial", error: `Bütçe sınırı aşıldı (${round4(spent)} / ${budget} USD)`, spent_usd: spent };
  }
  if (failed.length) {
    return { status: "partial", error: `Başarısız ajanlar: ${failed.join(", ")}`, spent_usd: spent };
  }
  return { status: "done", error: null, spent_usd: spent };
}
