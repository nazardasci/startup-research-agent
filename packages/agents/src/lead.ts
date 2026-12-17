import { generateText, isStepCount, tool } from "ai";
import { z } from "zod";
import type { AgentName, AgentOutput } from "@sra/shared";

type Model = Parameters<typeof generateText>[0]["model"];

/** What the lead needs to know about one finished agent run. */
export type LeadAgentResult = { status: "done" | "partial" | "failed"; output: AgentOutput | null };

export type LeadInput = {
  model: Model;
  /** Short text of the idea (title, problem, customer, ...). Never logged by this module. */
  ideaText: string;
  /** The research agents the lead may start. */
  agents: readonly AgentName[];
  /** Runs one agent (with its own timeout, retries, budget and database writes). */
  runAgent: (agent: AgentName, focus?: string) => Promise<LeadAgentResult>;
  /** Times one agent may be started (default 1: a second run would overwrite the first one's saved output). */
  maxRunsPerAgent?: number;
  /** Most agents running at the same time (default 2, because of the model and search rate limits). */
  maxParallel?: number;
  /** Maximum model steps in the lead loop (default agents + 2). */
  maxSteps?: number;
  /** Time limit for the whole lead loop including the agent runs (default 7 minutes). */
  timeoutMs?: number;
  now?: () => Date;
  /** Called when the lead starts an agent (focus is the lead's instruction, if any). */
  onRun?: (agent: AgentName, focus: string | undefined) => void;
  signal?: AbortSignal;
};

export type LeadResult = {
  /** Agents the lead model started, in start order. */
  started: AgentName[];
  /** Agents the lead never started: run afterwards by code, without a focus. */
  leftover: AgentName[];
  /** Set when the lead loop itself failed (all agents still ran). */
  loopError: unknown;
};

const CLAIM_CHARS = 120;
const MAX_CLAIMS = 3;

/** Short result the lead model sees: every loop step resends the history, so keep it small. */
export function summarizeForLead(agent: AgentName, result: LeadAgentResult) {
  const out = result.output;
  return {
    agent,
    status: result.status,
    findings: out?.findings.length ?? 0,
    sources: out?.sources.length ?? 0,
    score: out ? out.score.value : null,
    top_claims: (out?.findings ?? []).slice(0, MAX_CLAIMS).map((f) => f.claim.slice(0, CLAIM_CHARS)),
  };
}

function createLimiter(limit: number) {
  let active = 0;
  const queue: (() => void)[] = [];
  return async function run<T>(task: () => Promise<T>): Promise<T> {
    if (active >= limit) await new Promise<void>((resolve) => queue.push(resolve));
    else active++;
    try {
      return await task();
    } finally {
      // Hand the slot to the next waiting task, or free it.
      const next = queue.shift();
      if (next) next();
      else active--;
    }
  };
}

/**
 * A lead model that coordinates the research agents: it decides the order, which agents run
 * at the same time and an optional focus for each. The agents themselves are unchanged, so
 * their timeouts, budget checks and database records still apply. Agents the lead skips are
 * run by code afterwards, and if the lead fails the result is the same as running all of them.
 */
export async function runLeadAgent(input: LeadInput): Promise<LeadResult> {
  input.signal?.throwIfAborted();
  const maxRuns = input.maxRunsPerAgent ?? 1;
  const limiter = createLimiter(Math.max(1, input.maxParallel ?? 2));
  const runs = new Map<AgentName, number>();
  const started: AgentName[] = [];
  const pending: Promise<unknown>[] = [];

  const researchTool = tool({
    description: "Run one research agent and get a short summary of its result.",
    inputSchema: z.object({
      agent: z.enum([...input.agents] as [AgentName, ...AgentName[]]),
      focus: z.string().max(200).optional(),
    }),
    execute: async ({ agent, focus }) => {
      const used = runs.get(agent) ?? 0;
      if (used >= maxRuns) return { error: `${agent} already ran. Do not call it again.` };
      runs.set(agent, used + 1);
      started.push(agent);
      const cleanFocus = focus?.trim() || undefined;
      input.onRun?.(agent, cleanFocus);
      const run = limiter(() => input.runAgent(agent, cleanFocus));
      pending.push(run.catch(() => undefined));
      try {
        return summarizeForLead(agent, await run);
      } catch (error) {
        if (input.signal?.aborted) throw error;
        return { agent, status: "failed", findings: 0, sources: 0, score: null, top_claims: [] as string[] };
      }
    },
  });

  const today = (input.now?.() ?? new Date()).toISOString().slice(0, 10);
  const timeout = AbortSignal.timeout(input.timeoutMs ?? 420_000);
  const signal = input.signal ? AbortSignal.any([input.signal, timeout]) : timeout;
  let loopError: unknown = null;

  try {
    await generateText({
      model: input.model,
      tools: { research: researchTool },
      stopWhen: isStepCount(input.maxSteps ?? input.agents.length + 2),
      maxOutputTokens: 600,
      maxRetries: 0,
      abortSignal: signal,
      instructions:
        `You coordinate ${input.agents.length} research agents for a startup idea: ${input.agents.join(", ")}. ` +
        `Today's date is ${today}. ` +
        `Start every agent exactly once with the research tool; you may start several in the same step. ` +
        `Pass a short focus (at most 200 characters) only when the idea needs something specific that the agent would not search by default, ` +
        `such as a named programme, market or technology; otherwise leave it out. ` +
        `Do not write any analysis. When all agents have been started, reply with the single word: done`,
      prompt: `Startup idea:\n${input.ideaText}`,
    });
  } catch (error) {
    if (input.signal?.aborted) throw error;
    loopError = error;
  }

  // Never return while an agent the lead started is still running.
  await Promise.allSettled(pending);
  input.signal?.throwIfAborted();

  const leftover = input.agents.filter((agent) => !runs.has(agent));
  await Promise.allSettled(leftover.map((agent) => limiter(() => input.runAgent(agent))));
  input.signal?.throwIfAborted();

  return { started, leftover, loopError };
}
