import { generateText, isStepCount, tool } from "ai";
import { z } from "zod";
import type { Source } from "@sra/shared";

type SearchFn = (
  query: string,
  options: { maxResults: number; includeDomains?: string[] },
) => Promise<Source[]>;
type Model = Parameters<typeof generateText>[0]["model"];

/** The model sees each result as id + title + snippet; every step resends the whole history, so keep them short (Groq TPM). */
export const AGENTIC_SNIPPET_CHARS = 160;
export const AGENTIC_TITLE_CHARS = 100;
/** Default and upper bound for searches per agent in the agentic loop. */
export const AGENTIC_MAX_SEARCHES = 3;
/** Own time limit; leaves room for one Groq 429 wait (up to 20 s) inside the 180 s agent timeout. */
export const AGENTIC_TIMEOUT_MS = 75_000;

export type GatherSourcesInput = {
  model: Model;
  search: SearchFn;
  /** The agent's research goal (spec.task). */
  task: string;
  /** Starting query ideas; the model may rewrite them. */
  queryHints: string[];
  idPrefix: string;
  includeDomains?: string[];
  /** Capped at AGENTIC_MAX_SEARCHES (default). */
  maxSearches?: number;
  /** At least this many searches run: if the model stops early, unused query hints are searched (default 0). */
  minSearches?: number;
  maxResults: number;
  /** Own time limit for the loop, so a slow model cannot use up the whole job (default AGENTIC_TIMEOUT_MS). */
  timeoutMs?: number;
  /** Clock, so the current date given to the model can be tested. */
  now?: () => Date;
  /** Debug hook: called after each search with the query and the number of results. */
  onSearch?: (query: string, resultCount: number) => void;
  /** Called when the loop failed but its partial sources were kept. */
  onError?: (error: unknown) => void;
  signal?: AbortSignal;
};

/**
 * Lets the model decide which searches to run (within maxSearches) and collects
 * every result as a Source. The model only sees short snippets; the findings step
 * afterwards still works from the full source list, so the grounding rules are unchanged.
 * If the loop fails or times out, the sources collected so far are still returned.
 */
export async function gatherSourcesAgentically(input: GatherSourcesInput): Promise<Source[]> {
  const sources: Source[] = [];
  const seen = new Set<string>();
  const usedQueries = new Set<string>();
  let searches = 0;
  const maxSearches = Math.min(input.maxSearches ?? AGENTIC_MAX_SEARCHES, AGENTIC_MAX_SEARCHES);

  async function runSearch(query: string) {
    searches++;
    usedQueries.add(query);
    const results = await input.search(query, {
      maxResults: input.maxResults,
      includeDomains: input.includeDomains,
    });
    input.onSearch?.(query, results.length);
    const added: { id: string; title: string; snippet: string }[] = [];
    for (const r of results) {
      if (seen.has(r.url)) continue;
      seen.add(r.url);
      const source: Source = { ...r, id: `${input.idPrefix}${sources.length + 1}` };
      sources.push(source);
      added.push({
        id: source.id,
        title: source.title.slice(0, AGENTIC_TITLE_CHARS),
        snippet: (source.snippet ?? "").replace(/\s+/g, " ").trim().slice(0, AGENTIC_SNIPPET_CHARS),
      });
    }
    return added;
  }

  const searchWebTool = tool({
    description: "Search the web. Returns a short list of sources with ids.",
    inputSchema: z.object({ query: z.string().min(3).max(200) }),
    execute: async ({ query }) => {
      if (searches >= maxSearches) {
        return { error: "Search limit reached. Do not search again. Reply with the word: done" };
      }
      return { results: await runSearch(query) };
    },
  });

  const minSearches = Math.min(input.minSearches ?? 0, maxSearches);
  const today = (input.now?.() ?? new Date()).toISOString().slice(0, 10);
  const year = today.slice(0, 4);

  const timeout = AbortSignal.timeout(input.timeoutMs ?? AGENTIC_TIMEOUT_MS);
  const signal = input.signal ? AbortSignal.any([input.signal, timeout]) : timeout;

  try {
    await generateText({
      model: input.model,
      tools: { search_web: searchWebTool },
      stopWhen: isStepCount(maxSearches + 1),
      maxOutputTokens: 400,
      maxRetries: 0,
      abortSignal: signal,
      instructions:
        `You are a research assistant. Today's date is ${today}. Prefer the most recent data and use the current year (${year}) in queries when a year helps; ` +
        `never use an older year unless the research goal asks for history. ` +
        `Collect sources for the research goal using the search_web tool. ` +
        `Run at most ${maxSearches} searches${minSearches ? ` (at least ${minSearches})` : ""}, each with a different, specific query. ` +
        `Do not write any analysis. When you have enough sources, reply with the single word: done`,
      prompt: `Research goal: ${input.task}\nQuery ideas (you may rewrite them): ${input.queryHints.join(" | ")}`,
    });
  } catch (error) {
    // Job was stopped from outside, or nothing was collected: let the caller decide.
    if (input.signal?.aborted || sources.length === 0) throw error;
    // Otherwise keep the partial sources: the findings step grounds everything in them anyway.
    input.onError?.(error);
  }

  // Minimum: if the model stopped early, search the agent's own query hints that were not used yet.
  if (searches < minSearches && !input.signal?.aborted) {
    for (const hint of input.queryHints) {
      if (searches >= minSearches || input.signal?.aborted) break;
      if (hint.trim().length < 3 || usedQueries.has(hint)) continue;
      try {
        await runSearch(hint);
      } catch (error) {
        input.onError?.(error);
      }
    }
  }

  return sources;
}
