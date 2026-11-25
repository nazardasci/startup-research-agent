/// <reference types="node" />
import { test } from "node:test";
import assert from "node:assert/strict";
import type { IdeaDefinition } from "@sra/shared";
import type { JobSnapshot, ReportSnapshot } from "../../../web/src/lib/jobs/progress.ts";
import { pdfFileName, toReportScreen, type ReportScreenRow } from "./full-report.ts";
import { isLocalNetworkUrl, postJson, shareUrl, type Fetch } from "./http.ts";
import { activeTrack, buildVersions, canRetryScan, comparisonBase, decisionView, latestJobs, type VersionInput } from "./idea-detail.ts";
import { ideaStatus } from "./idea-status.ts";
import { format, translate } from "./translate.ts";

// Adım 2c'nin saf parçaları. Tüm veriler ÖRNEKTİR (sahte).

test("çeviri: ICU çoğul biçimi (=0 / one / other, # = sayı) ve iç içe yer tutucu", () => {
  const messages = {
    rounds: "{count, plural, one {# turun kaldı.} other {# turun kaldı.}}",
    flagged: "{count, plural, =0 {İşaretlenen yok.} other {# cümle işaretlendi.}}",
    views: "{count, plural, =0 {Görüntülenmedi} one {# görüntülenme} other {# görüntülenme}}",
    nested: "{count, plural, other {{name}: # adet}}",
    plain: "Kalan tur: {count}.",
  };
  assert.equal(translate(messages, "rounds", { count: 1 }), "1 turun kaldı.");
  assert.equal(translate(messages, "rounds", { count: 2 }), "2 turun kaldı.");
  assert.equal(translate(messages, "flagged", { count: 0 }), "İşaretlenen yok.");
  assert.equal(translate(messages, "flagged", { count: 4 }), "4 cümle işaretlendi.");
  assert.equal(translate(messages, "views", { count: 1 }), "1 görüntülenme");
  assert.equal(translate(messages, "nested", { count: 3, name: "Rakip" }), "Rakip: 3 adet");
  assert.equal(translate(messages, "plain", { count: 2 }), "Kalan tur: 2.");
  // Parametre yoksa yer tutucu olduğu gibi kalır; düz metindeki # değişmez
  assert.equal(format("{x} #1", {}), "{x} #1");
});

test("çeviri: web'in gerçek çoğul metinleri", async () => {
  const { default: en } = await import("../../../web/messages/en.json", { with: { type: "json" } });
  assert.equal(translate(en, "IdeaDetailPage.decision.roundsLeft", { count: 1 }), "1 improvement round left.");
  assert.equal(translate(en, "IdeaDetailPage.decision.roundsLeft", { count: 2 }), "2 improvement rounds left.");
  assert.equal(translate(en, "ReportPage.share.days", { count: 30 }), "30 days");
});

test("API: karar hata kodları aynen gelir, bilinmeyen -> failed", async () => {
  const codes = ["noRoundsLeft", "dailyLimit", "failed"] as const;
  const fake = (status: number, body: unknown) => (async () => new Response(JSON.stringify(body), { status })) as unknown as Fetch;
  assert.deepEqual(await postJson(fake(409, { error: "noRoundsLeft" }), "http://x", "t", {}, "failed", codes), { ok: false, code: "noRoundsLeft" });
  assert.deepEqual(await postJson(fake(429, { error: "dailyLimit", limit: 3 }), "http://x", "t", {}, "failed", codes), {
    ok: false,
    code: "dailyLimit",
    limit: 3,
  });
  assert.deepEqual(await postJson(fake(500, { error: "createFailed" }), "http://x", "t", {}, "failed", codes), { ok: false, code: "failed" });
});

test("paylaşım: web'deki link biçimi; yerel ağ adresi tanınır", () => {
  assert.equal(shareUrl("http://192.168.1.20:3000/", "tr", "abc"), "http://192.168.1.20:3000/tr/share/abc");
  assert.equal(isLocalNetworkUrl("http://192.168.1.20:3000"), true);
  assert.equal(isLocalNetworkUrl("http://10.0.0.5:3000"), true);
  assert.equal(isLocalNetworkUrl("http://172.20.1.1"), true);
  assert.equal(isLocalNetworkUrl("http://localhost:3000"), true);
  assert.equal(isLocalNetworkUrl("https://ornek-uygulama.example.com"), false);
  assert.equal(isLocalNetworkUrl("http://172.40.1.1"), false);
});

test("PDF dosya adı: Türkçe harfler sadeleşir, id ve dil eklenir", () => {
  assert.equal(pdfFileName("Öğrenci Şehir Çiftliği", "1234567890ab", "tr"), "ogrenci-sehir-ciftligi-12345678-tr.pdf");
  assert.equal(pdfFileName("  ", "abcdef1234", "en"), "report-abcdef12-en.pdf");
});

test("fikir durumu: arşivlenen fikir elendi sayılır", () => {
  assert.equal(ideaStatus({ id: "i", title: "Örnek", status: "archived", created_at: "2026-11-25T09:00:00Z", idea_versions: [] }), "rejected");
});

// ---------- Fikir detayı: sürümler, karşılaştırma, karar ----------

const criteria = ["market", "competition", "differentiation", "patent_risk", "funding", "feasibility"] as const;

const job = (id: string, type: "scan" | "deep", status: JobSnapshot["status"], created_at: string): JobSnapshot => ({
  id,
  type,
  status,
  created_at,
  started_at: created_at,
  finished_at: status === "running" || status === "queued" ? null : created_at,
});

const snapshot = (id: string, score: number, values: number[], flags: string[] = []): ReportSnapshot =>
  ({
    id,
    job_id: null,
    score,
    band: score >= 70 ? "good" : score >= 50 ? "medium" : "weak",
    content: {
      language: "tr",
      summary: "Örnek",
      competitors: [],
      scores: criteria.map((criterion, i) => ({ criterion, value: values[i], rationale: "Örnek", source_ids: ["s1"] })),
      flags,
      recommendation: "improve",
      recommendation_rationale: "Örnek",
      pivots: [],
      missing_agents: [],
      sources: [],
      errors: [],
    },
    needsTranslation: false,
    texts: {},
    created_at: "2026-11-25T10:00:00Z",
  }) as ReportSnapshot;

const definition = (problem: string): IdeaDefinition => ({
  title: "Örnek fikir",
  problem,
  target_customer: "Örnek müşteri",
  solution: "Örnek çözüm",
  value_proposition: "Örnek değer",
  sector: "Örnek sektör",
  geography: "Türkiye",
  revenue_model: "Abonelik",
  stage: "idea",
  keywords_tr: ["örnek"],
  keywords_en: ["sample"],
});

const versions: VersionInput[] = [
  { id: "v2", version_no: 2, definition: definition("Yeni problem"), created_at: "2026-11-25T11:00:00Z", jobs: [job("j2", "scan", "done", "2026-11-25T11:00:00Z")] },
  {
    id: "v1",
    version_no: 1,
    definition: definition("Eski problem"),
    created_at: "2026-11-25T09:00:00Z",
    jobs: [job("j1", "scan", "done", "2026-11-25T09:00:00Z")],
  },
];

test("sürümler: sırayla, puan, karar ve not (pivot) ile", () => {
  const reports = new Map([
    ["v1", snapshot("r1", 52, [3, 3, 2, 3, 3, 3], ["saturated_market"])],
    ["v2", snapshot("r2", 61, [3, 4, 3, 3, 3, 3], ["low_evidence"])],
  ]);
  const decisions = [{ report_id: "r1", choice: "improve", note: "Sadece üniversitelere odaklan" }];
  const views = buildVersions(versions, reports, decisions);
  assert.deepEqual(
    views.map((v) => [v.versionNo, v.score, v.decision?.choice ?? null]),
    [
      [1, 52, "improve"],
      [2, 61, null],
    ],
  );
  assert.equal(views[0].definition?.problem, "Eski problem");

  const base = comparisonBase(versions, reports, decisions);
  assert.ok(base);
  assert.equal(base.versionNo, 1);
  assert.equal(base.score, 52);
  assert.equal(base.change, "Sadece üniversitelere odaklan");
  assert.equal(base.nextDefinition?.problem, "Yeni problem");
  assert.deepEqual(base.content.flags, ["saturated_market"]);
});

test("karşılaştırma: tek sürüm ya da önceki sürümde rapor yoksa yok", () => {
  assert.equal(comparisonBase([versions[1]], new Map([["v1", snapshot("r1", 52, [3, 3, 3, 3, 3, 3])]]), []), null);
  assert.equal(comparisonBase(versions, new Map([["v2", snapshot("r2", 61, [3, 3, 3, 3, 3, 3])]]), []), null);
});

test("son işler: son sürümün en yeni taraması ve derin araştırması", () => {
  const withDeep: VersionInput[] = [
    { ...versions[0], jobs: [job("j2", "scan", "done", "2026-11-25T11:00:00Z"), job("d1", "deep", "running", "2026-11-25T12:00:00Z")] },
    versions[1],
  ];
  const { latest, scanJob, deepJob } = latestJobs(withDeep);
  assert.equal(latest?.id, "v2");
  assert.equal(scanJob?.id, "j2");
  assert.equal(deepJob?.id, "d1");
  // Süren derin araştırma izlenir; bitmişse süren tarama; hiçbiri yoksa null
  const scan = { job: scanJob!, runs: {} };
  const deep = { job: deepJob!, runs: {} };
  assert.equal(activeTrack({ scan, deep })?.job.id, "d1");
  assert.equal(activeTrack({ scan: { job: job("j3", "scan", "running", "x"), runs: {} }, deep: null })?.job.id, "j3");
  assert.equal(activeTrack({ scan, deep: { job: job("d1", "deep", "done", "x"), runs: {} } }), null);
});

test("karar alanı: kabul / elendi / karar verildi / açık (kalan tur)", () => {
  const base = { status: "draft", decided: false, roundsLeft: 2, fullReportId: null };
  assert.deepEqual(decisionView(base), { kind: "open", roundsLeft: 2 });
  assert.deepEqual(decisionView({ ...base, roundsLeft: 0 }), { kind: "open", roundsLeft: 0 });
  assert.deepEqual(decisionView({ ...base, decided: true }), { kind: "decided" });
  assert.deepEqual(decisionView({ ...base, status: "archived" }), { kind: "rejected" });
  assert.deepEqual(decisionView({ ...base, status: "accepted" }), { kind: "accepted" });
  assert.deepEqual(decisionView({ ...base, status: "accepted", fullReportId: "f1" }), { kind: "acceptedReady" });
});

test("yeniden tarama: sadece biten tarama rapor üretemediyse ve fikir taslaksa", () => {
  const done = { job: job("j1", "scan", "partial", "x"), runs: {} };
  assert.equal(canRetryScan({ scan: done, report: null, status: "draft" }), true);
  assert.equal(canRetryScan({ scan: done, report: snapshot("r", 50, [3, 3, 3, 3, 3, 3]), status: "draft" }), false);
  assert.equal(canRetryScan({ scan: { job: job("j1", "scan", "running", "x"), runs: {} }, report: null, status: "draft" }), false);
  assert.equal(canRetryScan({ scan: done, report: null, status: "archived" }), false);
});

// ---------- Rapor ekranı ----------

const source = { id: "s1", url: "https://example.org/rapor", title: "Örnek kaynak", accessed_at: "2026-11-11T10:00:00Z", snippet: "Örnek" };
const sentence = (text: string, source_ids: string[] = ["s1"]) => ({ text, source_ids, flag: null });
const fullContent = (language: "tr" | "en", summary: string) => ({
  language,
  sections: [{ id: "executive_summary", paragraphs: [[sentence(summary)]] }],
  competitors: [],
  grants: [],
  patents: [],
  scores: criteria.map((criterion) => ({ criterion, value: 3, rationale: "Örnek gerekçe.", source_ids: ["s1"] })),
  source_check: { sentences: 1, flagged: 0, unsourced_number: 0, unknown_source: 0 },
  missing_agents: [],
  sources: [source],
  errors: [],
});

const row = (patch: Partial<ReportScreenRow>): ReportScreenRow => ({
  id: "rep1",
  kind: "full",
  score: "50",
  content: fullContent("tr", "Örnek özet."),
  translations: null,
  created_at: "2026-11-25T10:00:00Z",
  idea_versions: { idea_id: "i1", ideas: { title: "Örnek fikir" } },
  ...patch,
});

test("rapor ekranı: detaylı rapor arayüz dilinde; yoksa önbellekteki çeviri; o da yoksa çeviri istenir", () => {
  const tr = toReportScreen(row({}), "tr");
  assert.equal(tr?.kind, "full");
  assert.equal(tr?.kind === "full" && tr.report.needsTranslation, false);
  assert.equal(tr?.kind === "full" && tr.report.score, 50);
  assert.equal(tr?.kind === "full" && tr.report.band, "medium");

  const untranslated = toReportScreen(row({}), "en");
  assert.equal(untranslated?.kind === "full" && untranslated.report.needsTranslation, true);

  const translations = { en: { content: fullContent("en", "Sample summary."), texts: { "Örnek fikir": "Sample idea" } } };
  const en = toReportScreen(row({ translations }), "en");
  assert.ok(en?.kind === "full");
  assert.equal(en.report.needsTranslation, false);
  assert.equal(en.report.ideaTitle, "Sample idea");
  assert.equal(en.report.content.sections[0].paragraphs[0][0].text, "Sample summary.");
});

test("rapor ekranı: ön rapor fikre bağlanır; şemaya uymayan içerik ya da puansız rapor gösterilmez", () => {
  const preliminary = toReportScreen(row({ kind: "preliminary", content: { ...snapshot("x", 50, [3, 3, 3, 3, 3, 3]).content, sources: [source] } }), "tr");
  assert.equal(preliminary?.kind, "preliminary");
  assert.equal(preliminary?.kind === "preliminary" && preliminary.ideaId, "i1");
  assert.equal(toReportScreen(row({ content: { language: "tr" } }), "tr"), null);
  assert.equal(toReportScreen(row({ score: null }), "tr"), null);
  assert.equal(toReportScreen(row({ idea_versions: null }), "tr"), null);
});
