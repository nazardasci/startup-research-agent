import { test } from "node:test";
import assert from "node:assert/strict";
import { SCORE_WEIGHTS } from "@sra/agents";
import type { AgentName, AgentOutput, IdeaDefinition, PreliminaryReport } from "@sra/shared";
import { leadIdeaText, runScanJob, type ScanJobDeps } from "./scan-job.ts";
import { createSupabaseStore, type JobRow, type JobStore } from "./store.ts";

// Hedef pazar bölgesi (docs/regions.md): worker işin bağlamından bölgeyi okur ve ajanlara
// verir; migration uygulanmadıysa TR varsayar ve loglar. Ağ yok. Veriler ÖRNEKTİR.

const definition: IdeaDefinition = {
  title: "Örnek Fikir",
  problem: "Örnek problem",
  target_customer: "Örnek müşteri",
  solution: "Örnek çözüm",
  value_proposition: "Örnek değer",
  sector: "Örnek sektör",
  geography: "Örnek bölge",
  revenue_model: "Örnek gelir",
  stage: "idea",
  keywords_tr: ["örnek"],
  keywords_en: ["example"],
};

const job: JobRow = {
  id: "j1",
  idea_version_id: "v1",
  type: "scan",
  status: "running",
  budget_usd: 1,
  spent_usd: 0,
  report_language: "en",
} as JobRow;

/** idea_versions okumasına sırayla yanıt veren sahte Supabase istemcisi */
function fakeDb(results: { data?: unknown; error?: unknown }[]) {
  const selects: string[] = [];
  let i = 0;
  const db = {
    from() {
      const builder: Record<string, unknown> = {
        select: (columns: string) => (selects.push(columns), builder),
        eq: () => builder,
        single: async () => {
          const r = results[Math.min(i++, results.length - 1)];
          return { data: r.data ?? null, error: r.error ?? null };
        },
      };
      return builder;
    },
  };
  return { db: db as never, selects };
}

test("iş bağlamı: fikrin bölgesi okunur (US)", async () => {
  const { db, selects } = fakeDb([{ data: { definition, ideas: { user_id: "u1", market_region: "US" } } }]);
  const context = await createSupabaseStore(db).loadJobContext(job);
  assert.equal(context.region, "US");
  assert.match(selects[0], /market_region/);
});

test("iş bağlamı: sütun yoksa (migration uygulanmamış) TR varsayılır ve 'migration ... uygulanmalı' loglanır", async (t) => {
  const warnings: string[] = [];
  t.mock.method(console, "warn", (message: string) => void warnings.push(message));
  const { db, selects } = fakeDb([
    { error: { code: "42703", message: "column ideas_1.market_region does not exist" } },
    { data: { definition, ideas: { user_id: "u1" } } },
  ]);
  const context = await createSupabaseStore(db).loadJobContext(job);
  assert.equal(context.region, "TR");
  assert.equal(selects.length, 2);
  assert.doesNotMatch(selects[1], /market_region/);
  assert.match(warnings.join("\n"), /TR varsayıldı \(migration 20261224000001 uygulanmalı\)/);
});

test("iş bağlamı: eski fikir (değer yok / bilinmeyen) TR", async () => {
  for (const market_region of [null, undefined, "DE"]) {
    const { db } = fakeDb([{ data: { definition, ideas: { user_id: "u1", market_region } } }]);
    assert.equal((await createSupabaseStore(db).loadJobContext(job)).region, "TR");
  }
});

test("lead fikir metni hedef pazar bölgesini içerir", () => {
  assert.match(leadIdeaText(definition, "US"), /Target market region: the United States/);
  assert.match(leadIdeaText(definition), /Target market region: Türkiye/);
});

function output(agent: AgentName): AgentOutput {
  const criterion = { market: "market", competitors: "competition", patents: "patent_risk", grants: "funding" } as const;
  return {
    agent,
    mode: "scan",
    status: "ok",
    findings: [{ claim: "Örnek bulgu", source_ids: ["s1"] }],
    score: { criterion: criterion[agent], value: 3, rationale: "örnek", source_ids: ["s1"] },
    sources: [{ id: "s1", url: "https://example.com/1", title: "Örnek", snippet: "örnek", accessed_at: "2026-12-24T10:00:00Z" }],
    confidence: "medium",
    cost_usd: 0,
    errors: [],
  };
}

for (const region of ["US", "TR", undefined] as const) {
  test(`tarama işi: bölge (${region ?? "yok -> TR"}) ajanlara ve ana ajana ulaşır`, async () => {
    const agentRegions: unknown[] = [];
    const mainRegions: unknown[] = [];
    const store = {
      loadJobContext: async () => ({ definition, locale: "en", ...(region ? { region } : {}) }),
      initAgentRuns: async () => {},
      updateAgentRun: async () => {},
      saveSources: async () => {},
      updateSpent: async () => {},
      saveReport: async () => {},
      finishJob: async () => {},
    } as unknown as JobStore;
    const deps: ScanJobDeps = {
      store,
      log: { info: () => {}, warn: () => {}, error: () => {} },
      search: async () => [],
      makeModel: () => ({}) as never,
      makeMainModel: () => ({}) as never,
      runAgent: async (input) => (agentRegions.push(input.region), { output: output(input.agent), errors: [] }),
      runPreliminary: async (input) => {
        mainRegions.push(input.region);
        return {
          report: { summary: "örnek" } as PreliminaryReport,
          score: { score: 60, band: "medium", items: [], weights: SCORE_WEIGHTS },
          errors: [],
        };
      },
      agentTimeoutMs: 50,
      retryDelayMs: 0,
    };
    const finish = await runScanJob(job, deps);
    assert.equal(finish.status, "done", finish.error ?? "");
    const expected = region ?? "TR";
    assert.deepEqual(agentRegions, [expected, expected, expected, expected]);
    assert.deepEqual(mainRegions, [expected]);
  });
}
