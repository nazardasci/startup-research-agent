import { test } from "node:test";
import assert from "node:assert/strict";
import type { AgentOutput, CriterionScore } from "@sra/shared";
import { rescoreJob } from "./rescore.ts";

// rescore-compare'in saf kısmı: kayıtlı çıktılardan yeni kurallarla puan. Veriler ÖRNEKTİR.

const AT = "2026-12-01T00:00:00.000Z";
const src = (id: string, url = `https://example.com/${id}`) => ({ id, url, title: `Örnek ${id}`, snippet: "örnek", accessed_at: AT });
const agentOut = (agent: AgentOutput["agent"], criterion: CriterionScore["criterion"], value: number, table?: AgentOutput["table"], url?: string): AgentOutput => ({
  agent,
  mode: "scan",
  status: "ok",
  errors: [],
  findings: [{ claim: "Örnek bulgu", source_ids: ["s1"] }],
  sources: [src("s1", url)],
  ...(table ? { table } : {}),
  score: { criterion, value, rationale: "örnek", source_ids: ["s1"] },
  confidence: "medium",
  cost_usd: 0,
});

test("rescoreJob: eski/yeni; etiketsiz eski çıktıda 'etiket yok'; pazar üst sınırı; eksik ajan", () => {
  const outputs = [
    agentOut("market", "market", 5, undefined, "https://www.hurriyet.com.tr/x"),
    agentOut("competitors", "competition", 4, Array.from({ length: 7 }, (_, i) => ({ name: `R${i}`, direct: "true", source_id: "s1" }))),
    agentOut("patents", "patent_risk", 4, [{ title: "Örnek patent", source_id: "s1" }]), // eski: etiket yok
  ];
  const rows = rescoreJob(outputs, null);
  const by = Object.fromEntries(rows.map((r) => [r.criterion, r]));
  assert.deepEqual([by.competition.old, by.competition.new], [4, 2]);
  assert.match(by.competition.note, /direct=7/);
  assert.deepEqual([by.patent_risk.old, by.patent_risk.new], [4, 3]);
  assert.match(by.patent_risk.note, /^etiket yok/);
  assert.deepEqual([by.funding.old, by.funding.new, by.funding.note], [null, null, "ajan sonucu yok"]);
  assert.deepEqual([by.market.old, by.market.new], [5, 3]);
  assert.equal(by.competition.basis, "doğrudan rakip 7");
  assert.match(by.competition.note, /provider_count yok/);
  assert.match(by.patent_risk.basis, /gerekçeli 0/);
  // Pazar bulgusunda provider_count'lu "200+ firma": rekabet sağlayıcı sayısından -> 1
  const market = { ...outputs[0], findings: [{ claim: "200+ firma bu hizmeti veriyor", value: 200, source_ids: ["s1"], provider_count: true as const }] };
  const withProviders = rescoreJob([market, ...outputs.slice(1)], null).find((r) => r.criterion === "competition")!;
  assert.equal(withProviders.new, 1);
  assert.equal(withProviders.basis, "sağlayıcı sayısı 200 (pazar bulgusu)");
  assert.doesNotMatch(withProviders.note, /provider_count yok/);
  // Ön raporun puanı varsa "eski" odur
  const report: CriterionScore[] = [{ criterion: "competition", value: 3, rationale: "örnek", source_ids: ["s1"] }];
  assert.equal(rescoreJob(outputs, report).find((r) => r.criterion === "competition")?.old, 3);
});
