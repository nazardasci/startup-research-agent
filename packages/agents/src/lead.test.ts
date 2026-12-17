import { test } from "node:test";
import assert from "node:assert/strict";
import { MockLanguageModelV4 } from "ai/test";
import type { AgentName, AgentOutput } from "@sra/shared";
import { runLeadAgent, summarizeForLead, type LeadAgentResult } from "./lead.ts";

// Tests for the lead agent: scripted fake lead model + fake agent runner (no network, no API quota).
// The idea text and agent results are EXAMPLE DATA.

const AGENTS = ["market", "competitors", "patents", "grants"] as AgentName[];

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};

type Call = { agent: string; focus?: string };
type Step = Call[] | "done" | "fail";

/** Model call n does what steps[n] says; the last step repeats. */
function scriptedLead(steps: Step[]) {
  let call = 0;
  return new MockLanguageModelV4({
    doGenerate: async () => {
      const step = steps[Math.min(call, steps.length - 1)];
      call++;
      if (step === "fail") throw new Error("lead failed");
      if (Array.isArray(step)) {
        return {
          content: step.map((c, i) => ({
            type: "tool-call" as const,
            toolCallId: `call-${call}-${i}`,
            toolName: "research",
            input: JSON.stringify(c),
          })),
          finishReason: { unified: "tool-calls" as const, raw: undefined },
          usage,
          warnings: [],
        };
      }
      return {
        content: [{ type: "text" as const, text: "done" }],
        finishReason: { unified: "stop" as const, raw: undefined },
        usage,
        warnings: [],
      };
    },
  });
}

function fakeResult(agent: AgentName): LeadAgentResult {
  return {
    status: "done",
    output: {
      agent,
      status: "ok",
      findings: [{ claim: `A finding about ${agent}` }],
      sources: [{ id: "x1" }],
      score: { criterion: agent, value: 3, rationale: "example", source_ids: ["x1"] },
    } as unknown as AgentOutput,
  };
}

function fakeRunner(options: { delayMs?: number; failFor?: AgentName } = {}) {
  const calls: { agent: AgentName; focus?: string }[] = [];
  let active = 0;
  let maxActive = 0;
  const runAgent = async (agent: AgentName, focus?: string): Promise<LeadAgentResult> => {
    calls.push({ agent, focus });
    active++;
    maxActive = Math.max(maxActive, active);
    if (options.delayMs) await new Promise((resolve) => setTimeout(resolve, options.delayMs));
    active--;
    if (agent === options.failFor) throw new Error("agent boom");
    return fakeResult(agent);
  };
  return { calls, runAgent, maxActive: () => maxActive };
}

const sorted = (names: readonly string[]) => [...names].sort();

test("lead starts every agent, passes the focus, and nothing is left over", async () => {
  const { calls, runAgent } = fakeRunner();
  const result = await runLeadAgent({
    ideaText: "Example idea",
    agents: AGENTS,
    runAgent,
    model: scriptedLead([
      [{ agent: "market", focus: "Turkish official statistics" }, { agent: "competitors" }],
      [{ agent: "patents" }, { agent: "grants", focus: "KOSGEB programmes" }],
      "done",
    ]),
  });
  assert.equal(calls.length, 4);
  assert.equal(calls.find((c) => c.agent === "market")?.focus, "Turkish official statistics");
  assert.equal(calls.find((c) => c.agent === "grants")?.focus, "KOSGEB programmes");
  assert.equal(calls.find((c) => c.agent === "competitors")?.focus, undefined);
  assert.deepEqual(result.leftover, []);
  assert.deepEqual(sorted(result.started), sorted(AGENTS));
});

test("an agent asked for twice runs once (maxRunsPerAgent 1); the rest run afterwards", async () => {
  const { calls, runAgent } = fakeRunner();
  const result = await runLeadAgent({
    ideaText: "Example idea",
    agents: AGENTS,
    runAgent,
    model: scriptedLead([[{ agent: "market" }], [{ agent: "market" }], "done"]),
  });
  assert.equal(calls.filter((c) => c.agent === "market").length, 1);
  assert.equal(calls.length, 4);
  assert.deepEqual(sorted(result.leftover), sorted(["competitors", "patents", "grants"]));
});

test("agents the lead never started are run by code without a focus", async () => {
  const { calls, runAgent } = fakeRunner();
  const result = await runLeadAgent({
    ideaText: "Example idea",
    agents: AGENTS,
    runAgent,
    model: scriptedLead([[{ agent: "market", focus: "Statistics" }], "done"]),
  });
  assert.equal(calls.length, 4);
  assert.deepEqual(sorted(result.leftover), sorted(["competitors", "patents", "grants"]));
  for (const name of result.leftover) assert.equal(calls.find((c) => c.agent === name)?.focus, undefined);
});

test("lead fails before starting anything: all agents run and the error is reported", async () => {
  const { calls, runAgent } = fakeRunner();
  const result = await runLeadAgent({
    ideaText: "Example idea",
    agents: AGENTS,
    runAgent,
    model: scriptedLead(["fail"]),
  });
  assert.equal(calls.length, 4);
  assert.deepEqual(sorted(result.leftover), sorted(AGENTS));
  assert.ok(result.loopError instanceof Error);
});

test("job stopped from outside: the error is thrown", async () => {
  const controller = new AbortController();
  controller.abort(new Error("job stopped"));
  const { runAgent } = fakeRunner();
  await assert.rejects(
    runLeadAgent({
      ideaText: "Example idea",
      agents: AGENTS,
      runAgent,
      signal: controller.signal,
      model: scriptedLead([[{ agent: "market" }], "done"]),
    }),
  );
});

test("at most maxParallel agents run at the same time (default 2)", async () => {
  const runner = fakeRunner({ delayMs: 20 });
  await runLeadAgent({
    ideaText: "Example idea",
    agents: AGENTS,
    runAgent: runner.runAgent,
    model: scriptedLead([AGENTS.map((agent) => ({ agent })), "done"]),
  });
  assert.equal(runner.calls.length, 4);
  assert.equal(runner.maxActive(), 2);
});

test("an agent that throws is reported as failed to the lead and not run again", async () => {
  const { calls, runAgent } = fakeRunner({ failFor: "market" });
  const result = await runLeadAgent({
    ideaText: "Example idea",
    agents: AGENTS,
    runAgent,
    model: scriptedLead([[{ agent: "market" }], "done"]),
  });
  assert.equal(calls.filter((c) => c.agent === "market").length, 1);
  assert.deepEqual(sorted(result.leftover), sorted(["competitors", "patents", "grants"]));
});

test("summary for the lead is short: three claims, each cut to 120 characters", () => {
  const output = {
    findings: Array.from({ length: 5 }, (_, i) => ({ claim: `${i}`.repeat(300) })),
    sources: [{ id: "x1" }, { id: "x2" }],
    score: { value: 4 },
  } as unknown as AgentOutput;
  const summary = summarizeForLead("market", { status: "partial", output });
  assert.equal(summary.findings, 5);
  assert.equal(summary.sources, 2);
  assert.equal(summary.score, 4);
  assert.equal(summary.top_claims.length, 3);
  assert.ok(summary.top_claims.every((c) => c.length === 120));
  const failed = summarizeForLead("grants", { status: "failed", output: null });
  assert.deepEqual([failed.findings, failed.sources, failed.score, failed.top_claims], [0, 0, null, []]);
});

test("today's date is given to the lead model", async () => {
  const model = scriptedLead(["done"]);
  const { runAgent } = fakeRunner();
  await runLeadAgent({
    ideaText: "Example idea",
    agents: AGENTS,
    runAgent,
    model,
    now: () => new Date("2026-12-17T09:00:00Z"),
  });
  assert.ok(JSON.stringify(model.doGenerateCalls[0].prompt).includes("2026-12-17"));
});
