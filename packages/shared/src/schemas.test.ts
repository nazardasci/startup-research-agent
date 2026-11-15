import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AgentOutputSchema,
  CriterionScoreSchema,
  FindingSchema,
  IdeaDefinitionSchema,
  SourceSchema,
} from "./index.ts";

// ---------- Geçerli örnekler ----------

const idea = {
  title: "Akıllı Sulama",
  problem: "Küçük çiftçiler suyu verimsiz kullanıyor.",
  target_customer: "Ege'deki küçük ölçekli zeytin üreticileri",
  solution: "Toprak nem sensörü ve mobil uygulama",
  value_proposition: "%30 daha az su tüketimi",
  sector: "Tarım teknolojileri",
  geography: "Türkiye",
  revenue_model: "Cihaz satışı + aylık abonelik",
  stage: "prototype",
  keywords_tr: ["akıllı sulama", "tarım sensörü"],
  keywords_en: ["smart irrigation", "soil moisture sensor"],
};

const source = {
  id: "s1",
  url: "https://example.org/rapor",
  title: "Örnek pazar raporu",
  accessed_at: "2026-11-11T10:00:00Z",
  snippet: "Pazar 2025'te 1,2 milyar USD.",
};

const finding = {
  claim: "Türkiye akıllı tarım pazarı 2025'te 1,2 milyar USD",
  value: 1.2,
  unit: "milyar USD",
  source_ids: ["s1"],
};

const score = {
  criterion: "market",
  value: 4,
  rationale: "Pazar büyük ve büyüyor.",
  source_ids: ["s1"],
};

const agentOutput = {
  agent: "market",
  mode: "scan",
  status: "ok",
  findings: [finding],
  score,
  sources: [source],
  confidence: "medium",
  cost_usd: 0.12,
  errors: [],
};

test("geçerli IdeaDefinition kabul edilir", () => {
  assert.equal(IdeaDefinitionSchema.safeParse(idea).success, true);
});

test("opsiyonel alanlarla IdeaDefinition kabul edilir", () => {
  const full = {
    ...idea,
    technology: "LoRaWAN",
    team_resources: "2 mühendis",
    assumptions: ["Çiftçiler akıllı telefon kullanıyor"],
  };
  assert.equal(IdeaDefinitionSchema.safeParse(full).success, true);
});

test("geçerli Source, Finding ve CriterionScore kabul edilir", () => {
  assert.equal(SourceSchema.safeParse(source).success, true);
  assert.equal(FindingSchema.safeParse(finding).success, true);
  assert.equal(CriterionScoreSchema.safeParse(score).success, true);
});

test("geçerli AgentOutput kabul edilir (tablo ile)", () => {
  const withTable = { ...agentOutput, table: [{ rakip: "X A.Ş.", fiyat: 100, aktif: true }] };
  assert.equal(AgentOutputSchema.safeParse(withTable).success, true);
});

// ---------- Geçersiz örnekler ----------

test("IdeaDefinition: zorunlu alan eksikse reddedilir", () => {
  const { problem: _problem, ...missing } = idea;
  assert.equal(IdeaDefinitionSchema.safeParse(missing).success, false);
});

test("IdeaDefinition: geçersiz stage reddedilir", () => {
  assert.equal(IdeaDefinitionSchema.safeParse({ ...idea, stage: "growth" }).success, false);
});

test("IdeaDefinition: boş anahtar kelime listesi ve boş metin reddedilir", () => {
  assert.equal(IdeaDefinitionSchema.safeParse({ ...idea, keywords_en: [] }).success, false);
  assert.equal(IdeaDefinitionSchema.safeParse({ ...idea, title: "   " }).success, false);
});

test("Source: geçersiz URL, http(s) dışı protokol ve tarih reddedilir", () => {
  assert.equal(SourceSchema.safeParse({ ...source, url: "rapor" }).success, false);
  assert.equal(SourceSchema.safeParse({ ...source, url: "javascript:alert(1)" }).success, false);
  assert.equal(SourceSchema.safeParse({ ...source, accessed_at: "dün" }).success, false);
});

test("Finding: kaynaksız iddia reddedilir", () => {
  assert.equal(FindingSchema.safeParse({ ...finding, source_ids: [] }).success, false);
});

test("CriterionScore: 1-5 dışı ve ondalıklı puan reddedilir", () => {
  assert.equal(CriterionScoreSchema.safeParse({ ...score, value: 0 }).success, false);
  assert.equal(CriterionScoreSchema.safeParse({ ...score, value: 6 }).success, false);
  assert.equal(CriterionScoreSchema.safeParse({ ...score, value: 3.5 }).success, false);
  assert.equal(CriterionScoreSchema.safeParse({ ...score, criterion: "team" }).success, false);
});

test("CriterionScore: kaynaksız puan reddedilir", () => {
  assert.equal(CriterionScoreSchema.safeParse({ ...score, source_ids: [] }).success, false);
  assert.equal(
    AgentOutputSchema.safeParse({ ...agentOutput, score: { ...score, source_ids: [] } }).success,
    false,
  );
});

test("AgentOutput: sources içinde olmayan kaynağa atıf reddedilir", () => {
  const bad = { ...agentOutput, findings: [{ ...finding, source_ids: ["s99"] }] };
  const result = AgentOutputSchema.safeParse(bad);
  assert.equal(result.success, false);
  assert.deepEqual(result.error?.issues[0]?.path, ["findings", 0, "source_ids", 0]);
});

test("AgentOutput: tekrar eden kaynak id'si, negatif maliyet ve geçersiz enum reddedilir", () => {
  assert.equal(AgentOutputSchema.safeParse({ ...agentOutput, sources: [source, source] }).success, false);
  assert.equal(AgentOutputSchema.safeParse({ ...agentOutput, cost_usd: -1 }).success, false);
  assert.equal(AgentOutputSchema.safeParse({ ...agentOutput, confidence: "very_high" }).success, false);
  assert.equal(AgentOutputSchema.safeParse({ ...agentOutput, agent: "finance" }).success, false);
});

// ---------- Ön rapor ----------

const criteria = ["market", "competition", "differentiation", "patent_risk", "funding", "feasibility"] as const;

const report = () => ({
  language: "tr",
  summary: "Örnek özet.",
  competitors: [{ name: "Örnek Rakip", url: "https://example.org/rakip", source_id: "s1" }],
  scores: criteria.map((criterion) => ({ criterion, value: 3, rationale: "Örnek gerekçe.", source_ids: ["s1"] })),
  flags: ["low_evidence"],
  recommendation: "improve",
  recommendation_rationale: "Örnek gerekçe.",
  pivots: ["Örnek pivot"],
  missing_agents: [],
  sources: [source],
  errors: [],
});

test("ön rapor: 6 kriter tam bir kez, kaynaklar listede", async () => {
  const { PreliminaryReportSchema } = await import("./index.ts");
  assert.equal(PreliminaryReportSchema.safeParse(report()).success, true);

  const missing = { ...report(), scores: report().scores.slice(0, 5) };
  assert.equal(PreliminaryReportSchema.safeParse(missing).success, false);

  const duplicate = report();
  duplicate.scores[5] = { ...duplicate.scores[0] };
  assert.equal(PreliminaryReportSchema.safeParse(duplicate).success, false);

  const unknownSource = report();
  unknownSource.competitors[0].source_id = "x9";
  assert.equal(PreliminaryReportSchema.safeParse(unknownSource).success, false);

  assert.equal(PreliminaryReportSchema.safeParse({ ...report(), flags: ["bilinmeyen"] }).success, false);
});
