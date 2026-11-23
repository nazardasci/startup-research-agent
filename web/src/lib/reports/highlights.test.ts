import { test } from "node:test";
import assert from "node:assert/strict";
import type { FullReport, ReportSentence } from "@sra/shared";
import { reportHighlights } from "./highlights.ts";

// Tüm cümleler ÖRNEKTİR.
const s = (text: string, source_ids = ["s1"], flag?: ReportSentence["flag"]): ReportSentence =>
  ({ text, source_ids, ...(flag ? { flag } : {}) }) as ReportSentence;
const report = (sections: Record<string, ReportSentence[]>, threats?: (ReportSentence & { assumption?: boolean })[]) =>
  ({
    sections: Object.entries(sections).map(([id, list]) => ({ id, paragraphs: [list] })),
    ...(threats ? { swot: { threats } } : {}),
  }) as unknown as FullReport;

test("karar özetin ilk cümlesi, bulgular kalan kaynaklı cümlelerdir", () => {
  const result = reportHighlights(
    report({
      executive_summary: [s("karar"), s("a"), s("kaynaksız", []), s("işaretli", ["s2"], "unsourced_number"), s("b")],
      market: [s("c"), s("d")],
      recommendations: [s("öneri")],
    }),
  );
  assert.equal(result.verdict?.text, "karar");
  assert.deepEqual(result.findings.map((x) => x.text), ["a", "b", "c"]);
});

test("riskler SWOT tehditlerinden gelir, varsayımlar öne çıkarılmaz", () => {
  const result = reportHighlights(
    report({ executive_summary: [s("karar")], risks: [s("bağlam cümlesi")] }, [
      s("tehdit 1"),
      { ...s("varsayım"), assumption: true },
      s("tehdit 2"),
    ]),
  );
  assert.deepEqual(result.risks.map((x) => x.text), ["tehdit 1", "tehdit 2"]);
});

test("SWOT yoksa riskler bölümü kullanılır; özet yoksa karar öneriden gelir", () => {
  const result = reportHighlights(report({ risks: [s("r1"), s("r2"), s("r3"), s("r4")], recommendations: [s("öneri")] }));
  assert.equal(result.verdict?.text, "öneri");
  assert.deepEqual(result.risks.map((x) => x.text), ["r1", "r2", "r3"]);
});
