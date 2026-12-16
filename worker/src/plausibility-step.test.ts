import { test } from "node:test";
import assert from "node:assert/strict";
import { MockLanguageModelV4 } from "ai/test";
import type { UsageRecord } from "@sra/agents";
import { FullReportSchema, type FullReport, type IdeaDefinition, type Source } from "@sra/shared";
import type { Logger } from "./log.ts";
import { runPlausibilityStep } from "./scan-job.ts";

// Worker'daki rakam makullük adımı: bütçe, log, model kullanımı, hata dayanıklılığı.
// Rapor, kaynaklar ve rakamlar ÖRNEK VERİDİR.

const source = (id: string, snippet: string): Source => ({
  id,
  url: `https://example.org/${id}`,
  title: `Örnek ${id}`,
  accessed_at: "2026-12-16T10:00:00Z",
  snippet,
});
const sources = [source("s1", "The niche grows at a CAGR of 300%."), source("s2", "Global market: 9 billion USD.")];
const criteria = ["market", "competition", "differentiation", "patent_risk", "funding", "feasibility"] as const;

const report = (): FullReport =>
  FullReportSchema.parse({
    language: "tr",
    sections: [
      {
        id: "market",
        paragraphs: [
          [
            { text: "Niş yıllık %300 büyüyor.", source_ids: ["s1"], flag: null },
            { text: "Küresel pazar 7 milyar USD.", source_ids: ["s2"], flag: null },
          ],
        ],
      },
    ],
    competitors: [],
    grants: [],
    patents: [],
    scores: criteria.map((criterion) => ({ criterion, value: 3, rationale: "Örnek gerekçe.", source_ids: ["s1"] })),
    source_check: { sentences: 2, flagged: 0, unsourced_number: 0, unknown_source: 0 },
    missing_agents: [],
    sources,
    errors: [],
  });

const definition = { geography: "Türkiye" } as IdeaDefinition;

function recorder() {
  const lines: string[] = [];
  const log: Logger = {
    info: (m) => void lines.push(`info ${m}`),
    warn: (m) => void lines.push(`warn ${m}`),
    error: (m) => void lines.push(`error ${m}`),
  };
  return { log, lines };
}

const modelReturning = (items: unknown[]) =>
  new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: "text", text: JSON.stringify({ items }) }],
      finishReason: { unified: "stop", raw: undefined },
      usage: {
        inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
        outputTokens: { total: 1, text: 1, reasoning: undefined },
      },
      warnings: [],
    }),
  });

test("makullük adımı: rapora sonuç eklenir; ucuz model kullanımı adımın maliyetine yazılır; puan değişmez", async () => {
  const { log, lines } = recorder();
  const usage: UsageRecord[] = [];
  const model = modelReturning([
    { id: "n1", status: "suspicious", note: "Olağan dışı büyüme." },
    { id: "n2", status: "not_in_source", note: "Kaynak 9 milyar diyor." },
  ]);
  const original = report();
  const result = await runPlausibilityStep(
    original,
    { job: { id: "job-1" }, definition, locale: "tr", outputs: [], remainingUsd: 0.5, usage },
    {
      log,
      makeCheckModel: (onUsage) => {
        onUsage({ provider: "groq.chat", modelId: "örnek-model", inputTokens: 500, outputTokens: 80 });
        return model;
      },
    },
  );
  assert.equal(result.plausibility?.model_step, "done");
  assert.equal(result.plausibility?.flagged, 2);
  assert.deepEqual(result.scores, original.scores);
  assert.equal(usage.length, 1);
  assert.ok(lines.includes("info makullük kontrolü bitti"));
});

test("makullük adımı: bütçe yetmiyorsa model çağrılmaz, loglanır; kural sonuçları yine yazılır", async () => {
  const { log, lines } = recorder();
  const model = modelReturning([]);
  const result = await runPlausibilityStep(
    report(),
    { job: { id: "job-1" }, definition, locale: "tr", outputs: [], remainingUsd: -0.2, usage: [] },
    { log, makeCheckModel: () => model },
  );
  assert.equal(model.doGenerateCalls.length, 0);
  assert.equal(result.plausibility?.model_step, "skipped_budget");
  assert.equal(result.plausibility?.flagged, 2);
  assert.ok(lines.includes("warn bütçe: makullük kontrolünün model adımı atlandı (sadece kurallar)"));
});

test("makullük adımı: beklenmeyen hata raporu kaybettirmez (kontrolsüz yazılır)", async () => {
  const { log, lines } = recorder();
  const broken = { ...report(), sections: null } as unknown as FullReport;
  const result = await runPlausibilityStep(
    broken,
    { job: { id: "job-1" }, definition, locale: "tr", outputs: [], remainingUsd: 1, usage: [] },
    { log },
  );
  assert.equal(result, broken);
  assert.equal(result.plausibility, undefined);
  assert.ok(lines.includes("error makullük kontrolü yapılamadı; rapor kontrolsüz yazılıyor"));
});
