import { test } from "node:test";
import assert from "node:assert/strict";
import { MockLanguageModelV4 } from "ai/test";
import type { AgentOutput, IdeaDefinition, Source, TableRow } from "@sra/shared";
import { grantDeadlines } from "./deadline-wording.ts";
import { reportTables } from "./full.ts";
import { fundingScore } from "./rubric.ts";
import { runScanAgent, type ScanModelOutput } from "./scan/run.ts";
import { grantYear, isStaleGrant, saysExpired, STALE_PROMPT_RULE } from "./stale-grants.ts";

// Eski / süresi dolmuş hibe programları (docs/scoring.md "Fon"). Sahte arama + sahte model, ağ yok.
// Programlar, duyuru numaraları ve kaynaklar ÖRNEKTİR.

const NOW = new Date("2026-12-24T10:00:00Z");

test("duyuru yılı: NIH PA/PAR/RFA, NSF YY-NNN, adda / başlıkta dört haneli yıl; en yenisi", () => {
  assert.equal(grantYear({ program: "PA-12-196 Small Business Innovation Research" }), 2012);
  assert.equal(grantYear({ program: "SBIR", url: "https://grants.nih.gov/grants/guide/rfa-files/RFA-AI-19-001.html" }), 2019, "adresteki duyuru numarası");
  assert.equal(grantYear({ program: "Örnek", title: "RFA-AI-19-001: Örnek Çağrı" }), 2019);
  assert.equal(grantYear({ program: "PAR-25-123 Örnek" }), 2025);
  assert.equal(grantYear({ program: "NSF SBIR/STTR Phase I", snippet: "Solicitation NSF 26-510 ..." }), 2026);
  assert.equal(grantYear({ program: "2019 Yılı Çağrısı" }), 2019);
  assert.equal(grantYear({ program: "2019-2026 Destek Programı" }), 2026);
  // Özetteki serbest yıl sayılmaz ("2005'te kuruldu")
  assert.equal(grantYear({ program: "KOSGEB Girişimcilik Desteği", snippet: "KOSGEB 2005 yılında kuruldu." }), null);
});

test("stale: PA-12-196 -> evet; NSF 26-510 -> hayır; '2026 Yılı 2. Dönem' -> hayır; tarih doğrulanmışsa asla", () => {
  assert.equal(isStaleGrant({ program: "PA-12-196 Small Business Innovation Research (SBIR) Grant", deadline_verified: false }, NOW), true);
  assert.equal(isStaleGrant({ program: "NSF SBIR Phase I", snippet: "NSF 26-510 solicitation", deadline_verified: false }, NOW), false);
  assert.equal(isStaleGrant({ program: "TÜBİTAK 1512 2026 Yılı 2. Dönem Çağrısı", deadline_verified: false }, NOW), false);
  assert.equal(isStaleGrant({ program: "BiGG 2019 Yılı Çağrısı", deadline_verified: false }, NOW), true);
  // Sınır: 2024 (2 yıl önce) stale değil, 2023 stale
  assert.equal(isStaleGrant({ program: "Örnek 2024 Çağrısı" }, NOW), false);
  assert.equal(isStaleGrant({ program: "Örnek 2023 Çağrısı" }, NOW), true);
  assert.equal(isStaleGrant({ program: "PA-12-196", deadline_verified: true }, NOW), false);
});

test("stale: kaynak 'expired / archived / closed' ya da 'süresi doldu / kapandı' diyorsa", () => {
  for (const text of ["This funding opportunity has expired.", "Archived solicitation", "Status: Closed", "Applications closed on May 1.", "Başvuru süresi dolmuştur.", "Çağrı kapanmıştır."]) {
    assert.equal(saysExpired(text), true, text);
  }
  for (const text of ["Closed-loop irrigation", "Applications are accepted on a rolling basis.", "Başvurular yıl boyu açık."]) {
    assert.equal(saysExpired(text), false, text);
  }
  assert.equal(isStaleGrant({ program: "SBIR Phase I", snippet: "This notice has expired." }, NOW), true);
  assert.equal(isStaleGrant({ program: "SBIR Phase I", snippet: "This notice has expired.", deadline_verified: true }, NOW), false);
});

// ---------- Puan, rapor, prompt ----------

const src = (id: string): Source => ({ id, url: `https://www.sbir.gov/${id}`, title: `Örnek ${id}`, snippet: "örnek", accessed_at: NOW.toISOString() });
const grants = (table: TableRow[]): AgentOutput => ({
  agent: "grants",
  mode: "scan",
  status: "ok",
  findings: [{ claim: "Örnek bulgu", source_ids: ["g1"] }],
  table,
  score: { criterion: "funding", value: 3, rationale: "örnek", source_ids: ["g1"] },
  sources: [src("g1"), src("g2"), src("g3")],
  confidence: "medium",
  cost_usd: 0,
  errors: [],
});

test("fon puanı: stale program sayılmaz (rolling olsa da); gerekçe bunu söyler", () => {
  const rows: TableRow[] = [
    { program: "PA-12-196 SBIR (örnek)", fit: "direct", rolling: true, deadline_verified: false, stale: true, source_id: "g1" },
    { program: "Örnek Program", fit: "general", deadline_verified: false, source_id: "g2" },
  ];
  const score = fundingScore(grants(rows), "tr");
  assert.equal(score.value, 3, "stale olmasa 4 olurdu");
  assert.equal(score.detail.stale, 1);
  assert.match(score.rationale, /1 eski duyuru \(güncelliği doğrulanmadı\) sayılmadı\./);
  assert.match(fundingScore(grants(rows), "en").rationale, /1 old announcement\(s\)/);
  assert.equal(fundingScore(grants([rows[0]]), "en").value, 1);
  // Stale program "açık" yazılamaz
  assert.deepEqual(grantDeadlines([grants(rows)]), { verified: [], unverified: ["PA-12-196 SBIR (örnek)", "Örnek Program"] });
});

test("detaylı rapor: stale program tablodan çıkar, ayrı listeye (stale_grants) gider", () => {
  const rows: TableRow[] = [
    { program: "PA-12-196 SBIR (örnek)", stale: true, deadline_verified: false, source_id: "g1" },
    { program: "Örnek Program", deadline_verified: true, source_id: "g2" },
  ];
  const tables = reportTables([grants(rows)], [src("g1"), src("g2")]);
  assert.deepEqual(tables.grants.map((g) => g.program), ["Örnek Program"]);
  assert.deepEqual(tables.stale_grants?.map((g) => g.program), ["PA-12-196 SBIR (örnek)"]);
  assert.equal(reportTables([grants([rows[1]])], [src("g2")]).stale_grants, undefined);
  assert.match(STALE_PROMPT_RULE, /stale: true/);
});

// ---------- Tarama ajanı: kod işaretler ----------

const definition: IdeaDefinition = {
  title: "Örnek Fikir",
  problem: "Örnek problem",
  target_customer: "Örnek müşteri",
  solution: "Örnek çözüm",
  value_proposition: "Örnek değer",
  sector: "Örnek sektör",
  geography: "United States",
  revenue_model: "Örnek gelir",
  stage: "idea",
  keywords_tr: ["örnek"],
  keywords_en: ["example"],
};

function mockModel(output: ScanModelOutput) {
  return new MockLanguageModelV4({
    doGenerate: async () => ({
      content: [{ type: "text", text: JSON.stringify(output) }],
      finishReason: { unified: "stop", raw: undefined },
      usage: {
        inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
        outputTokens: { total: 1, text: 1, reasoning: undefined },
      },
      warnings: [],
    }),
  });
}

test("tarama (US): PA-12-196 stale işaretlenir, NSF 26-510 işaretlenmez; model stale yazsa da kod belirler", async () => {
  const sources: Source[] = [
    { ...src("x"), url: "https://grants.nih.gov/grants/guide/pa-files/PA-12-196.html", title: "PA-12-196: SBIR Grant (Parent R43/R44)", snippet: "Applications accepted on standard dates." },
    { ...src("y"), url: "https://seedfund.nsf.gov/solicitation", title: "NSF 26-510 SBIR/STTR Phase I", snippet: "Proposals accepted on a rolling basis." },
  ];
  const search = async () => sources;
  const model = mockModel({
    findings: [{ claim: "NSF SBIR Phase I proposals are accepted on a rolling basis", value: null, unit: null, source_ids: ["g2"] }],
    rows: [
      { program: "PA-12-196 SBIR Grant", url: null, deadline: null, fit: "direct", rolling: "false", source_id: "g1" },
      { program: "NSF SBIR/STTR Phase I", url: null, deadline: null, fit: "direct", rolling: "true", stale: "true", source_id: "g2" },
    ],
    confidence: "medium",
  } as ScanModelOutput);
  const { output } = await runScanAgent({ agent: "grants", definition, locale: "en", region: "US" }, { model, search, now: () => NOW });
  assert.deepEqual(output?.table?.map((r) => [r.program, r.stale === true]), [
    ["PA-12-196 SBIR Grant", true],
    ["NSF SBIR/STTR Phase I", false],
  ]);
  // Fon: stale sayılmaz; NSF rolling -> 1 güvenilir -> 4
  assert.equal(output?.score.value, 4);
});
