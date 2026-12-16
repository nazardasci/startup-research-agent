import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { GROWTH_MAX, GROWTH_MIN } from "@sra/agents";
import {
  FullReportSchema,
  PlausibilityModelStepSchema,
  PlausibilityMetricSchema,
  PlausibilityReasonSchema,
  PlausibilityStatusSchema,
  type FullReport,
  type Plausibility,
} from "@sra/shared";
import { annotateFullReport, flaggedClaims, marksByLocation, sentenceMarks, showModelNote } from "./plausibility.ts";

// Rakam makullük kontrolünün görünümü. Rapor ve rakamlar ÖRNEK VERİDİR.

const criteria = ["market", "competition", "differentiation", "patent_risk", "funding", "feasibility"] as const;
const source = { id: "s1", url: "https://example.org/s1", title: "Örnek", accessed_at: "2026-12-16T10:00:00Z", snippet: "Örnek." };

const base = (): FullReport =>
  FullReportSchema.parse({
    language: "tr",
    sections: [
      {
        id: "market",
        paragraphs: [
          [
            { text: "Niş yıllık %300 büyüyor.", source_ids: ["s1"], flag: null },
            { text: "Küresel pazar 9 milyar USD.", source_ids: ["s1"], flag: null },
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
    sources: [source],
    errors: [],
  });

const claim = (id: string, location: string, status: "consistent" | "suspicious" | "not_in_source") => ({
  id,
  location,
  quote: id === "n1" ? "%300" : "9 milyar USD",
  metric: id === "n1" ? ("growth_rate" as const) : ("market_size" as const),
  value: 1,
  unit: null,
  scope: null,
  year: null,
  source_ids: ["s1"],
  status,
  reasons: status === "consistent" ? [] : (["rate_out_of_range"] as const).slice(),
  note: "Örnek not.",
  checked_by: "rules" as const,
});

const plausibility = (): Plausibility => ({
  version: 1,
  language: "tr",
  claims: [claim("n1", "sections.0.paragraphs.0.0", "suspicious"), claim("n2", "sections.0.paragraphs.0.1", "consistent")],
  flagged: 1,
  model_step: "done",
});

test("eski rapor (kontrol yok): içerik aynı nesne, işaret ve özet yok", () => {
  const report = base();
  const { content, marks } = annotateFullReport(report);
  assert.equal(content, report);
  assert.equal(marks.size, 0);
  assert.deepEqual(flaggedClaims(undefined), []);
  assert.ok(content.sections[0].paragraphs[0].every((s) => sentenceMarks(s).length === 0));
});

test("kontrollü rapor: sadece şüpheli cümle işaretlenir; orijinal içerik değişmez", () => {
  const report = { ...base(), plausibility: plausibility() };
  const { content, marks } = annotateFullReport(report);
  assert.notEqual(content, report);
  const [growth, market] = content.sections[0].paragraphs[0];
  assert.deepEqual(
    sentenceMarks(growth).map((c) => c.id),
    ["n1"],
  );
  assert.deepEqual(sentenceMarks(market), []);
  assert.deepEqual([...marks.keys()], ["sections.0.paragraphs.0.0"]);
  assert.deepEqual(sentenceMarks(report.sections[0].paragraphs[0][0]), []);
  // Hepsi tutarlıysa kopya yok
  const clean = { ...base(), plausibility: { ...plausibility(), claims: [claim("n2", "x", "consistent")], flagged: 0 } };
  assert.equal(annotateFullReport(clean).content, clean);
  assert.equal(marksByLocation(clean.plausibility).size, 0);
});

test("model notu sadece kontrolün dilinde gösterilir (çeviride gerekçe kodları yeterli)", () => {
  assert.equal(showModelNote(plausibility(), "tr"), true);
  assert.equal(showModelNote(plausibility(), "en"), false);
  assert.equal(showModelNote(undefined, "tr"), false);
});

const messages = (locale: string) =>
  JSON.parse(readFileSync(join(import.meta.dirname, "..", "..", "..", "messages", `${locale}.json`), "utf8"));

test("metinler: tr/en/es/ru her durum, metrik, gerekçe ve model adımı için; büyüme aralığı koddaki sabitle aynı", () => {
  for (const locale of ["tr", "en", "es", "ru"]) {
    const m = messages(locale).Plausibility;
    for (const key of ["summary", "summaryDetail", "allClear", "show", "mark", "modelNote"]) assert.equal(typeof m[key], "string", `${locale}.${key}`);
    for (const s of PlausibilityStatusSchema.options) assert.equal(typeof m.status[s], "string", `${locale}.status.${s}`);
    for (const s of PlausibilityMetricSchema.options) assert.equal(typeof m.metric[s], "string", `${locale}.metric.${s}`);
    for (const s of PlausibilityReasonSchema.options) assert.equal(typeof m.reasons[s], "string", `${locale}.reasons.${s}`);
    for (const s of PlausibilityModelStepSchema.options.filter((x) => x === "skipped_budget" || x === "failed")) {
      assert.equal(typeof m.modelStep[s], "string", `${locale}.modelStep.${s}`);
    }
  }
  assert.equal(GROWTH_MIN, -50);
  assert.equal(GROWTH_MAX, 100);
  assert.match(messages("tr").Plausibility.reasons.rate_out_of_range, /-%50 ile %100/);
  assert.match(messages("en").Plausibility.reasons.rate_out_of_range, /-50% and 100%/);
  assert.equal(messages("tr").Plausibility.status.not_in_source, "Kaynakta yok");
});

test("görünüm: detaylı rapor sayfası ve PDF işaretli kopyayı kullanır; özet raporun başında", () => {
  const view = readFileSync(join(import.meta.dirname, "..", "..", "components", "reports", "FullReportView.tsx"), "utf8");
  assert.match(view, /annotateFullReport\(report\.content\)/);
  assert.match(view, /<ReportHero report=\{marked\}[^\n]*\/>\s*<PlausibilitySummary plausibility=\{content\.plausibility\}/);
  const card = readFileSync(join(import.meta.dirname, "..", "..", "components", "ideas", "PreliminaryReportCard.tsx"), "utf8");
  assert.match(card, /<PlausibilitySummary plausibility=\{content\.plausibility\} \/>/);
  const pdf = readFileSync(join(import.meta.dirname, "pdf.tsx"), "utf8");
  assert.match(pdf, /annotateFullReport\(original\.content\)/);
});
