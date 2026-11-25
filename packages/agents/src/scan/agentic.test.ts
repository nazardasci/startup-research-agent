import { test } from "node:test";
import assert from "node:assert/strict";
import { MockLanguageModelV4 } from "ai/test";
import type { Source } from "@sra/shared";
import { gatherSourcesAgentically } from "./agentic.ts";

// Tests for the agentic search loop: fake search + scripted fake model (no network, no API quota).
// Sources and queries are EXAMPLE DATA.

const NOW = "2026-11-15T10:00:00.000Z";

function src(url: string, title = "Example"): Source {
  return { id: "s1", url, title, snippet: "Example snippet with a number 42.", accessed_at: NOW };
}

type Step = { query: string } | "done" | "fail" | "hang";

const usage = {
  inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
  outputTokens: { total: 1, text: 1, reasoning: undefined },
};

/** Model call n does what steps[n] says; the last step repeats. */
function scriptedModel(steps: Step[]) {
  let call = 0;
  return new MockLanguageModelV4({
    doGenerate: async (options) => {
      const step = steps[Math.min(call, steps.length - 1)];
      call++;
      if (step === "fail") throw new Error("model failed");
      if (step === "hang") {
        await new Promise<never>((_, reject) => {
          options.abortSignal?.addEventListener("abort", () => reject(options.abortSignal?.reason), { once: true });
        });
      }
      if (typeof step === "object") {
        return {
          content: [
            {
              type: "tool-call" as const,
              toolCallId: `call-${call}`,
              toolName: "search_web",
              input: JSON.stringify({ query: step.query }),
            },
          ],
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

function fakeSearch(results: Source[][]) {
  const calls: string[] = [];
  const search = async (query: string) => {
    calls.push(query);
    return results[calls.length - 1] ?? [];
  };
  return { calls, search };
}

const base = { task: "Find market size data", queryHints: ["hint a", "hint b"], idPrefix: "m", maxSearches: 3, maxResults: 5 };

test("model picks its own queries; ids are m1.. and a repeated url is one source", async () => {
  const A = src("https://example.com/a");
  const B = src("https://example.com/b");
  const C = src("https://example.com/c");
  const { calls, search } = fakeSearch([[A, B], [B, C]]);
  const sources = await gatherSourcesAgentically({
    ...base,
    search,
    model: scriptedModel([{ query: "first query" }, { query: "second query" }, "done"]),
  });
  assert.deepEqual(calls, ["first query", "second query"]);
  assert.deepEqual(
    sources.map((s) => [s.id, s.url]),
    [
      ["m1", "https://example.com/a"],
      ["m2", "https://example.com/b"],
      ["m3", "https://example.com/c"],
    ],
  );
});

test("search limit: a search beyond maxSearches is refused and not run", async () => {
  const { calls, search } = fakeSearch([[src("https://example.com/a")], [src("https://example.com/b")]]);
  const sources = await gatherSourcesAgentically({
    ...base,
    maxSearches: 1,
    search,
    model: scriptedModel([{ query: "query one" }, { query: "query two" }, "done"]),
  });
  assert.equal(calls.length, 1);
  assert.deepEqual(sources.map((s) => s.id), ["m1"]);
});

test("model fails after one search: the sources collected so far are returned", async () => {
  const { search } = fakeSearch([[src("https://example.com/a")]]);
  const sources = await gatherSourcesAgentically({
    ...base,
    search,
    model: scriptedModel([{ query: "query one" }, "fail"]),
  });
  assert.equal(sources.length, 1);
});

test("model fails before any source: the error is thrown (caller falls back to fixed queries)", async () => {
  const { search } = fakeSearch([]);
  await assert.rejects(
    gatherSourcesAgentically({ ...base, search, model: scriptedModel(["fail"]) }),
    /model failed/,
  );
});

test("own timeout: a model that hangs after one search still returns that source", async () => {
  const { search } = fakeSearch([[src("https://example.com/a")]]);
  const sources = await gatherSourcesAgentically({
    ...base,
    timeoutMs: 50,
    search,
    model: scriptedModel([{ query: "query one" }, "hang"]),
  });
  assert.equal(sources.length, 1);
});

test("job stopped from outside: the error is thrown even if sources were collected", async () => {
  const controller = new AbortController();
  controller.abort(new Error("job stopped"));
  const { search } = fakeSearch([[src("https://example.com/a")]]);
  await assert.rejects(
    gatherSourcesAgentically({
      ...base,
      signal: controller.signal,
      search,
      model: scriptedModel([{ query: "query one" }, "done"]),
    }),
  );
});

test("onSearch reports each query with its result count", async () => {
  const seen: [string, number][] = [];
  const { search } = fakeSearch([[src("https://example.com/a"), src("https://example.com/b")]]);
  await gatherSourcesAgentically({
    ...base,
    search,
    onSearch: (query, count) => seen.push([query, count]),
    model: scriptedModel([{ query: "query one" }, "done"]),
  });
  assert.deepEqual(seen, [["query one", 2]]);
});

test("minSearches: if the model stops after one search, unused query hints are searched", async () => {
  const { calls, search } = fakeSearch([[src("https://example.com/a")], [src("https://example.com/b")]]);
  const sources = await gatherSourcesAgentically({
    ...base,
    minSearches: 2,
    search,
    model: scriptedModel([{ query: "query one" }, "done"]),
  });
  assert.deepEqual(calls, ["query one", "hint a"]);
  assert.equal(sources.length, 2);
});

test("minSearches: nothing extra runs when the model already searched enough", async () => {
  const { calls, search } = fakeSearch([[src("https://example.com/a")], [src("https://example.com/b")]]);
  await gatherSourcesAgentically({
    ...base,
    minSearches: 2,
    search,
    model: scriptedModel([{ query: "query one" }, { query: "query two" }, "done"]),
  });
  assert.deepEqual(calls, ["query one", "query two"]);
});

test("today's date and year are given to the model", async () => {
  const model = scriptedModel(["done"]);
  const { search } = fakeSearch([]);
  await gatherSourcesAgentically({
    ...base,
    search,
    model,
    now: () => new Date("2026-11-25T09:00:00Z"),
  });
  assert.ok(JSON.stringify(model.doGenerateCalls[0].prompt).includes("2026-11-25"));
});
