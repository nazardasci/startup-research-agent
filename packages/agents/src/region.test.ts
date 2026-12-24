import { test } from "node:test";
import assert from "node:assert/strict";
import { MockLanguageModelV4 } from "ai/test";
import type { AgentOutput, IdeaDefinition, Source } from "@sra/shared";
import { contactQueries } from "./plan.ts";
import { interpretPreliminaryOutput, type PreliminaryModelOutput } from "./preliminary.ts";
import { regionNotes, reportRegion, SBIR_NOTE } from "./region.ts";
import { marketHasStrongSource, rubricGuide } from "./rubric.ts";
import { runScanAgent, type ScanModelOutput } from "./scan/run.ts";
import { AGENT_SPECS, agentQueries, agentSpec } from "./scan/specs.ts";
import { SCORE_CRITERIA } from "./score.ts";

// Hedef pazar bölgesi (docs/regions.md): ABD profili ve TR'nin değişmediği. Sahte arama + sahte
// model (ağ yok). Fikir, kaynaklar, programlar ve model çıktıları ÖRNEKTİR.

const NOW = new Date("2026-12-24T10:00:00Z");
const definition: IdeaDefinition = {
  title: "Örnek Drone İlaçlama Hizmeti",
  problem: "Çiftçiler ilaçlamaya çok zaman harcıyor",
  target_customer: "Small farms",
  solution: "On-demand drone spraying service",
  value_proposition: "Cheaper and faster spraying",
  sector: "Agriculture",
  geography: "Texas, United States",
  revenue_model: "Per-acre fee",
  stage: "idea",
  keywords_tr: ["drone ilaçlama"],
  keywords_en: ["drone spraying", "crop spraying service"],
};

const source = (url: string, title: string, snippet: string): Source => ({ id: "s1", url, title, snippet, accessed_at: NOW.toISOString() });

function capture(output: ScanModelOutput) {
  const prompts: string[] = [];
  const model = new MockLanguageModelV4({
    doGenerate: async (options) => {
      prompts.push(JSON.stringify(options.prompt));
      return {
        content: [{ type: "text", text: JSON.stringify(output) }],
        finishReason: { unified: "stop", raw: undefined },
        usage: {
          inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
          outputTokens: { total: 1, text: 1, reasoning: undefined },
        },
        warnings: [],
      };
    },
  });
  return { model, prompts };
}

function fakeSearch(results: Source[][]) {
  const calls: { query: string; includeDomains?: string[] }[] = [];
  return {
    calls,
    search: async (query: string, options: { includeDomains?: string[] }) => {
      calls.push({ query, includeDomains: options.includeDomains });
      return results[calls.length - 1] ?? [];
    },
  };
}

// ---------- Hibe ----------

test("US hibe: includeDomains SBIR/grants/SBA/NSF/NIH; hostname .gov ile bitmeli (eyalet siteleri geçer)", async () => {
  const fake = fakeSearch([
    [
      source("https://www.sbir.gov/topics/1", "SBIR Phase I", "Applications are accepted on a rolling basis for SBIR Phase I."),
      source("https://gov.texas.gov/business/grant", "Texas Enterprise Fund", "Texas Enterprise Fund supports small businesses."),
      source("https://sbir.gov.evil.com/apply", "Sahte", "Apply now."),
      source("https://www.example.com/grants", "Blog", "List of grants."),
    ],
    [],
  ]);
  const { model, prompts } = capture({
    findings: [{ claim: "SBIR Phase I applications are accepted on a rolling basis", value: null, unit: null, source_ids: ["g1"] }],
    rows: [
      { program: "SBIR Phase I", url: null, deadline: null, fit: "direct", rolling: "true", source_id: "g1" },
      { program: "Texas Enterprise Fund", url: null, deadline: null, fit: "general", rolling: "false", source_id: "g2" },
    ],
    confidence: "medium",
  });
  const { output, errors } = await runScanAgent(
    { agent: "grants", definition, locale: "en", region: "US" },
    { model, search: fake.search, now: () => NOW },
  );
  assert.deepEqual(fake.calls[0].includeDomains, ["sbir.gov", "grants.gov", "sba.gov", "seedfund.nsf.gov", "nsf.gov", "nih.gov"]);
  assert.deepEqual(output?.sources.map((s) => s.url), ["https://www.sbir.gov/topics/1", "https://gov.texas.gov/business/grant"]);
  assert.ok(errors.includes("2 source(s) outside the allowed domains or with an unsafe address were dropped."), "atılan kaynak notu");
  // Aynı kurallar: rolling kaynak metninde geçiyor -> güvenilir; puan kodla
  assert.deepEqual(output?.table?.map((r) => r.rolling), [true, false]);
  assert.equal(output?.score.value, 4);
  assert.match(prompts[0], /SBIR\/STTR, SBA, NSF, NIH and state programs/);
  assert.match(prompts[0], /Target market region: the United States\. Money amounts for this market are in USD/);
  assert.match(prompts[0], /\(official source\) SBIR Phase I/);
  assert.match(prompts[0], /deadline_verified|rolling/);
});

test("TR hibe aynen: TÜBİTAK/KOSGEB alan adları; .gov sitesi atılır; bölge satırı yok", async () => {
  assert.deepEqual(agentSpec("grants", "TR"), AGENT_SPECS.grants);
  assert.deepEqual(agentSpec("grants").includeDomains, ["tubitak.gov.tr", "kosgeb.gov.tr"]);
  const fake = fakeSearch([[source("https://www.sbir.gov/x", "SBIR", "x"), source("https://www.kosgeb.gov.tr/x", "KOSGEB Destek", "Destek programı.")], []]);
  const { model, prompts } = capture({
    findings: [{ claim: "KOSGEB destek programı var", value: null, unit: null, source_ids: ["g1"] }],
    rows: [],
    confidence: "medium",
  });
  const { output } = await runScanAgent({ agent: "grants", definition, locale: "tr" }, { model, search: fake.search, now: () => NOW });
  assert.deepEqual(output?.sources.map((s) => s.url), ["https://www.kosgeb.gov.tr/x"]);
  assert.doesNotMatch(prompts[0], /Target market region/);
});

// ---------- Pazar, patent, rakip ----------

test("US sorguları: pazar Census/BLS, patent 'US patent', rakip g2/capterra (derin); TR sorguları değişmedi", () => {
  assert.ok(agentQueries("market", definition, "scan", "US").some((q) => /Census Bureau BLS/.test(q)));
  assert.ok(agentQueries("market", definition, "deep", "US").some((q) => /SBA Office of Advocacy/.test(q)));
  assert.ok(agentQueries("patents", definition, "scan", "US").every((q) => /^US\b/.test(q)));
  assert.ok(agentQueries("competitors", definition, "deep", "US").some((q) => /g2 capterra/.test(q)));
  assert.deepEqual(agentQueries("market", definition), agentQueries("market", definition, "scan", "TR"));
  assert.ok(agentQueries("market", definition, "deep").some((q) => /TÜİK/.test(q)));
  assert.match(agentSpec("patents", "US").task, /Prefer U\.S\. patents/);
  assert.match(agentSpec("market", "US").task, /USD/);
});

test("US pazar: census.gov A (üst sınır yok); TR listesinde aynı kaynak D", () => {
  const market = {
    findings: [{ claim: "Örnek bulgu", source_ids: ["m1"] }],
    sources: [{ id: "m1", url: "https://www.census.gov/x", title: "Census", snippet: "x", accessed_at: NOW.toISOString() }],
  };
  assert.equal(marketHasStrongSource(market, "US"), true);
  assert.equal(marketHasStrongSource(market, "TR"), false);
  assert.equal(marketHasStrongSource(market), false, "varsayılan TR");
});

test("ölçüt metni: US'de 'the United States / the target region'; TR metni aynen", () => {
  assert.match(rubricGuide("market", "US"), /nothing for the United States \/ the target region/);
  assert.match(rubricGuide("market"), /nothing for Türkiye \/ the target region/);
  for (const c of SCORE_CRITERIA) if (c !== "market") assert.equal(rubricGuide(c, "US"), rubricGuide(c, "TR"));
});

// ---------- Rapor: bölge kaydı ve SBIR/STTR notu ----------

const AT = NOW.toISOString();
const src = (id: string, url = `https://example.com/${id}`) => ({ id, url, title: `Örnek ${id}`, snippet: "örnek", accessed_at: AT });

function agentOut(agent: AgentOutput["agent"], table?: AgentOutput["table"]): AgentOutput {
  const id = `${agent[0]}1`;
  const criterion = { market: "market", competitors: "competition", patents: "patent_risk", grants: "funding" } as const;
  return {
    agent,
    mode: "scan",
    status: "ok",
    findings: [{ claim: `Örnek ${agent} bulgusu`, source_ids: [id] }],
    ...(table ? { table } : {}),
    score: { criterion: criterion[agent], value: 3, rationale: "örnek", source_ids: [id] },
    sources: [src(id)],
    confidence: "medium",
    cost_usd: 0,
    errors: [],
  };
}

const sbirGrants = [{ program: "SBIR Phase I (örnek)", deadline_verified: false, fit: "direct", source_id: "g1" }];
const outputsWith = (grants: AgentOutput["table"]) => [agentOut("market"), agentOut("competitors", []), agentOut("patents", []), agentOut("grants", grants)];

function modelOutput(): PreliminaryModelOutput {
  return {
    summary: "Örnek özet.",
    competitors: [],
    scores: SCORE_CRITERIA.map((criterion) => ({ criterion, value: 3, rationale: "Örnek gerekçe.", source_ids: ["m1"] })),
    flags: [],
    recommendation: "improve",
    recommendation_rationale: "Örnek öneri.",
    pivots: [],
  };
}

test("SBIR/STTR uygunluk notu: US + SBIR programı -> rapora kısa not; TR'de ya da SBIR yoksa not yok", () => {
  assert.deepEqual(regionNotes(outputsWith(sbirGrants), "US", "en"), [SBIR_NOTE.en]);
  assert.deepEqual(regionNotes(outputsWith([{ program: "STTR Phase II", source_id: "g1" }]), "US", "tr"), [SBIR_NOTE.tr]);
  assert.deepEqual(regionNotes(outputsWith([{ program: "Texas Enterprise Fund", source_id: "g1" }]), "US", "en"), []);
  assert.deepEqual(regionNotes(outputsWith(sbirGrants), "TR", "en"), []);
  // Not sayı içermez (rapordaki sayılar sadece bulgulardan)
  for (const note of Object.values(SBIR_NOTE)) assert.doesNotMatch(note, /\d/);

  const base = { definition, missing: [], locale: "en" as const };
  const us = interpretPreliminaryOutput(modelOutput(), { ...base, outputs: outputsWith(sbirGrants), region: "US" }).report;
  assert.deepEqual(us.region, { code: "US", currency: "USD" });
  assert.deepEqual(us.region_notes, [SBIR_NOTE.en]);
  const tr = interpretPreliminaryOutput(modelOutput(), { ...base, outputs: outputsWith(sbirGrants) }).report;
  assert.deepEqual(tr.region, reportRegion("TR"));
  assert.equal(tr.region_notes, undefined);
});

// ---------- İletişim (plan ajanı) ----------

test("US iletişim aramaları: SBDC, SCORE, üniversite TTO / kuluçka, melek ağı, dernek, eyalet ajansı; TR aynen", () => {
  const us = contactQueries(definition, "US");
  for (const pattern of [/SBDC/, /SCORE/, /technology transfer office incubator/, /angel investor network/, /industry association/, /state economic development agency/]) {
    assert.ok(us.some((q) => pattern.test(q)), String(pattern));
  }
  assert.ok(us.every((q) => !/KOSGEB|teknopark/.test(q)));
  const tr = contactQueries(definition);
  assert.ok(tr.some((q) => /KOSGEB/.test(q)));
  assert.deepEqual(tr, contactQueries(definition, "TR"));
});
