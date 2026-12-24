import { test } from "node:test";
import assert from "node:assert/strict";
import {
  AgentOutputSchema,
  CriterionScoreSchema,
  FindingSchema,
  IdeaDefinitionSchema,
  isSafeSourceUrl,
  SourceSchema,
  urlInDomains,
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

// ---------- Detaylı rapor: uygulama planı ve iletişim (ÖRNEK VERİ) ----------

const sentence = (text: string, source_ids: string[] = []) => ({ text, source_ids, flag: null });

const fullReport = () => ({
  language: "tr",
  sections: [{ id: "executive_summary", paragraphs: [[sentence("Örnek özet.", ["s1"])]] }],
  competitors: [],
  grants: [
    {
      program: "Örnek Destek Programı",
      url: "https://example.org/destek",
      amount: null,
      deadline: "31.12.2026",
      deadline_verified: true,
      source_id: "s1",
    },
  ],
  patents: [],
  scores: criteria.map((criterion) => ({ criterion, value: 3, rationale: "Örnek gerekçe.", source_ids: ["s1"] })),
  source_check: { sentences: 1, flagged: 0, unsourced_number: 0, unknown_source: 0 },
  missing_agents: [],
  sources: [source],
  errors: [],
});

const phase = (id: string) => ({
  id,
  goal: [sentence("Örnek hedef.")],
  tasks: [sentence("Örnek görev.")],
  success_metrics: [sentence("20 örnek görüşme.")],
  team: ["Kurucu"],
  risks: [sentence("Örnek risk.", ["s1"])],
  budget: [],
  grants: id === "mvp" ? ["Örnek Destek Programı"] : [],
});

const roadmap = () => ({
  phases: ["mvp", "pilot", "growth"].map(phase),
  mvp_features: [sentence("Örnek özellik.")],
  deferred: [sentence("Ertelenen örnek özellik.")],
});

const contacts = () => ({
  institutions: [
    {
      name: "Örnek Teknopark",
      type: "technopark",
      url: "https://example.org/teknopark",
      why: [sentence("Örnek gerekçe.", ["s1"])],
      phase: "pilot",
      source_id: "s1",
    },
  ],
  roles: [
    {
      role: "Örnek rol",
      why: "Örnek gerekçe.",
      phase: "mvp",
      search_keywords: "örnek rol",
      linkedin_url: "https://www.linkedin.com/search/results/people/?keywords=%C3%B6rnek%20rol",
    },
  ],
  interview_questions: ["Örnek soru?"],
  first_message: "Merhaba [Ad], örnek mesaj.",
});

test("detaylı rapor: yol haritası ve iletişim olmadan da geçerli (eski raporlar)", async () => {
  const { FullReportSchema } = await import("./index.ts");
  assert.equal(FullReportSchema.safeParse(fullReport()).success, true);
  assert.equal(FullReportSchema.safeParse({ ...fullReport(), roadmap: roadmap(), contacts: contacts() }).success, true);
});

test("yol haritası: 3 aşama sırayla, kaynaklar ve hibe adları raporda", async () => {
  const { FullReportSchema } = await import("./index.ts");
  const parse = (r: ReturnType<typeof roadmap>) => FullReportSchema.safeParse({ ...fullReport(), roadmap: r }).success;

  assert.equal(parse({ ...roadmap(), phases: roadmap().phases.slice(0, 2) }), false);
  assert.equal(parse({ ...roadmap(), phases: [...roadmap().phases].reverse() }), false);

  const unknownSource = roadmap();
  unknownSource.phases[1].risks[0].source_ids = ["s9"];
  assert.equal(parse(unknownSource), false);

  const unknownGrant = roadmap();
  unknownGrant.phases[0].grants = ["Raporda olmayan program"];
  assert.equal(parse(unknownGrant), false);

  const tooMany = roadmap();
  tooMany.mvp_features = Array.from({ length: 6 }, () => sentence("Örnek özellik."));
  assert.equal(parse(tooMany), false);
});

test("iletişim: kurum kaynağı listede, rol bağlantısı sadece LinkedIn araması", async () => {
  const { FullReportSchema, ContactsSchema } = await import("./index.ts");
  const parse = (c: ReturnType<typeof contacts>) => FullReportSchema.safeParse({ ...fullReport(), contacts: c }).success;

  const unknownSource = contacts();
  unknownSource.institutions[0].source_id = "s9";
  assert.equal(parse(unknownSource), false);

  const profile = contacts();
  profile.roles[0].linkedin_url = "https://www.linkedin.com/in/ornek-kisi";
  assert.equal(parse(profile), false);

  const badType = contacts();
  badType.institutions[0].type = "bank";
  assert.equal(parse(badType), false);

  assert.equal(ContactsSchema.safeParse({ ...contacts(), interview_questions: Array(6).fill("Soru?") }).success, false);
});

const item = (text: string, source_ids: string[] = [], assumption = false) => ({ text, source_ids, flag: null, assumption });
const canvas = () => ({
  problem: [item("Örnek problem.", ["s1"])],
  customer_segments: [item("Örnek müşteri.", [], true)],
  unique_value_proposition: [item("Örnek değer.")],
  solution: [item("Örnek çözüm.")],
  channels: [item("Örnek kanal.", [], true)],
  revenue_streams: [],
  cost_structure: [],
  key_metrics: [item("Örnek metrik.")],
  unfair_advantage: [],
});
const swot = () => ({
  strengths: [item("Örnek güçlü yön.")],
  weaknesses: [item("Örnek zayıf yön.", [], true)],
  opportunities: [item("Örnek fırsat.", ["s1"])],
  threats: [item("Örnek tehdit.", ["s1"])],
});

test("kanvas ve SWOT: isteğe bağlı, 9 kutu, madde sınırı ve kaynaklar raporda", async () => {
  const { FullReportSchema, LeanCanvasSchema, SwotSchema } = await import("./index.ts");
  assert.equal(FullReportSchema.safeParse({ ...fullReport(), canvas: canvas(), swot: swot() }).success, true);

  const missingBox: Record<string, unknown> = canvas();
  delete missingBox.unfair_advantage;
  assert.equal(LeanCanvasSchema.safeParse(missingBox).success, false);
  assert.equal(LeanCanvasSchema.safeParse({ ...canvas(), problem: Array(5).fill(item("Madde.")) }).success, false);
  assert.equal(SwotSchema.safeParse({ ...swot(), threats: Array(6).fill(item("Madde.")) }).success, false);
  // assumption alanı zorunlu
  assert.equal(SwotSchema.safeParse({ ...swot(), strengths: [{ text: "Madde.", source_ids: [], flag: null }] }).success, false);

  const unknownCanvas = canvas();
  unknownCanvas.problem[0].source_ids = ["s9"];
  assert.equal(FullReportSchema.safeParse({ ...fullReport(), canvas: unknownCanvas }).success, false);
  const unknownSwot = swot();
  unknownSwot.threats[0].source_ids = ["s9"];
  assert.equal(FullReportSchema.safeParse({ ...fullReport(), swot: unknownSwot }).success, false);
});

// ---------- Rakam makullük kontrolü (ÖRNEK VERİ) ----------

const plausibility = (source_ids: string[]) => ({
  version: 1,
  language: "tr",
  claims: [
    {
      id: "n1",
      location: "sections.0.paragraphs.0.0",
      quote: "%300",
      metric: "growth_rate",
      value: 300,
      unit: "%",
      scope: null,
      year: null,
      source_ids,
      status: "suspicious",
      reasons: ["rate_out_of_range"],
      note: null,
      checked_by: "rules",
    },
  ],
  flagged: 1,
  model_step: "skipped_budget",
});

test("makullük: eski raporlar (alan yok) geçerli; alan varsa kaynak id'leri kaynakçada olmalı", async () => {
  const { FullReportSchema, PreliminaryReportSchema } = await import("./index.ts");
  assert.equal(FullReportSchema.safeParse(fullReport()).success, true);
  assert.equal(PreliminaryReportSchema.safeParse(report()).success, true);
  assert.equal(FullReportSchema.safeParse({ ...fullReport(), plausibility: plausibility(["s1"]) }).success, true);
  assert.equal(PreliminaryReportSchema.safeParse({ ...report(), plausibility: plausibility([]) }).success, true);
  assert.equal(FullReportSchema.safeParse({ ...fullReport(), plausibility: plausibility(["x9"]) }).success, false);
  assert.equal(
    FullReportSchema.safeParse({ ...fullReport(), plausibility: { ...plausibility([]), model_step: "bilinmeyen" } }).success,
    false,
  );
});

test("rapor yolları: ön rapor alanları ve detaylı rapor cümleleri; yol haritası hedefleri kontrol dışı", async () => {
  const { reportTextUnits, FullReportSchema } = await import("./index.ts");
  assert.deepEqual(
    reportTextUnits(report() as never).map((u) => u.location),
    ["summary", "recommendation_rationale", "pivots.0", ...criteria.map((c) => `scores.${c}`)],
  );
  const full = FullReportSchema.parse({ ...fullReport(), roadmap: roadmap() });
  const units = reportTextUnits(full);
  assert.equal(units[0].location, "sections.0.paragraphs.0.0");
  assert.equal(units[0].sentence, full.sections[0].paragraphs[0][0]);
  assert.ok(units.some((u) => u.location === "roadmap.phases.0.risks.0"));
  assert.ok(!units.some((u) => u.location.includes("success_metrics")));
});

test("Source: kullanıcı adı/parola içeren ya da hostname'i boş adres reddedilir", () => {
  for (const url of ["https://ukg@tubitak.gov.tr/destek", "https://kosgeb.gov.tr@evil.com/hibe", "https://a:b@example.com/", "https://:p@example.com/"]) {
    assert.equal(isSafeSourceUrl(url), false, url);
    assert.equal(SourceSchema.safeParse({ ...source, url }).success, false, url);
  }
  assert.equal(isSafeSourceUrl("ftp://example.com/x"), false);
  assert.equal(isSafeSourceUrl("file:///etc/passwd"), false);
  assert.equal(isSafeSourceUrl("https://www.kosgeb.gov.tr/destek"), true);
});

test("urlInDomains: alan adının kendisi ya da alt alanı kabul, benzer görünenler red", () => {
  const domains = ["tubitak.gov.tr", "kosgeb.gov.tr"];
  for (const url of ["https://www.kosgeb.gov.tr/site/tr/genel/destek", "https://kosgeb.gov.tr/", "https://TUBITAK.gov.tr/bigg", "https://www.kosgeb.gov.tr./x"]) {
    assert.equal(urlInDomains(url, domains), true, url);
  }
  for (const url of [
    "https://ukg@tubitak.gov.tr/destek",
    "https://kosgeb.gov.tr@evil.com/hibe",
    "https://kosgeb.gov.tr.evil.com/hibe",
    "https://evilkosgeb.gov.tr/",
    "https://evil.com/kosgeb.gov.tr",
    "http://kosgeb.gov.tr:80@evil.com/",
  ]) {
    assert.equal(urlInDomains(url, domains), false, url);
  }
});
