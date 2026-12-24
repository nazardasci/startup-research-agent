import { test } from "node:test";
import assert from "node:assert/strict";
import type { AgentOutput, TableRow } from "@sra/shared";
import {
  applyCap,
  codeScore,
  competitionScore,
  competitionValue,
  fundingScore,
  marketHasStrongSource,
  patentRiskScore,
  providerCount,
  RUBRIC,
  rubricGuide,
  rollingInText,
} from "./rubric.ts";
import { prescreenSystemPrompt } from "./prescreen.ts";
import { SCORE_CRITERIA } from "./score.ts";

// Puanlama sürüm 2 kod kuralları (docs/scoring.md). Tüm adlar, adresler ve sayılar ÖRNEKTİR.

const AT = "2026-12-01T00:00:00.000Z";
const src = (id: string, url = `https://example.com/${id}`) => ({ id, url, title: `Örnek ${id}`, snippet: "örnek", accessed_at: AT });

type Out = Pick<AgentOutput, "findings" | "sources"> & { table?: TableRow[] };

function out(table: TableRow[], findings: AgentOutput["findings"] = [], urls: Record<string, string> = {}): Out {
  const ids = new Set(["r0", ...table.map((r) => String(r.source_id)), ...findings.flatMap((f) => f.source_ids)]);
  return { table, findings, sources: [...ids].map((id) => src(id, urls[id])) };
}
const competitors = (n: number, direct: boolean | string = true): TableRow[] =>
  Array.from({ length: n }, (_, i) => ({ name: `Örnek Rakip ${i + 1}`, direct, source_id: `c${i + 1}` }));

// ---------- Rekabet ----------

test("rekabet: doğrudan rakip sayısı sınırları 0/2/3/5/6/10/11", () => {
  const expected: Record<number, number> = { 0: 4, 2: 4, 3: 3, 5: 3, 6: 2, 10: 2, 11: 1 };
  for (const [n, value] of Object.entries(expected)) {
    const score = competitionScore(out(competitors(Number(n))), "tr");
    assert.equal(score.value, value, `n=${n}`);
    assert.equal(score.detail.direct, Number(n));
    assert.equal(score.unverified, Number(n) === 0);
  }
  assert.equal(competitionValue(1), 4);
});

test("rekabet: gerekçeyi kod yazar; kaynaklar doğrudan rakip satırlarının", () => {
  const rows = [...competitors(7), { name: "Örnek Dolaylı", direct: false, source_id: "x1" }];
  const score = competitionScore(out(rows), "tr");
  assert.equal(score.value, 2);
  assert.equal(score.rationale, "7 doğrudan rakip bulundu → 2/5.");
  assert.deepEqual(score.source_ids, ["c1", "c2", "c3", "c4", "c5"]);
  assert.ok(!score.source_ids.includes("x1"));
  assert.equal(score.labeled, true);
});

test("rekabet: dolaylı rakipler ve etiketsiz satırlar sayılmaz; 0 -> 4 ve doğrulanmalı", () => {
  const score = competitionScore(out([...competitors(3, false), { name: "Örnek", source_id: "y1" }]), "tr");
  assert.equal(score.value, 4);
  assert.equal(score.unverified, true);
  assert.match(score.rationale, /doğrulanmalı/);
  // Sadece etiketsiz satırlar: "etiket yok"
  assert.equal(competitionScore(out([{ name: "Örnek", source_id: "y1" }]), "tr").labeled, false);
  // Model "true"/"evet" yazabilir
  assert.equal(competitionScore(out(competitors(3, "true")), "tr").value, 3);
});

test("rekabet: bulgudaki sağlayıcı sayısı (grounded) doğrudan sayıyı geçerse o kullanılır", () => {
  const findings = [{ claim: "Türkiye'de 200+ şirket bu alanda hizmet veriyor", value: 200, unit: "şirket", source_ids: ["m1"] }];
  const score = competitionScore(out(competitors(2), findings), "tr");
  assert.equal(score.value, 1);
  assert.equal(score.detail.n, 200);
  assert.deepEqual(score.source_ids, ["c1", "c2", "m1"]);
  assert.match(score.rationale, /200 sağlayıcı/);
});

test("providerCount: sayı + sağlayıcı sözcüğü; yıl, yüzde ve alakasız sayılar sayılmaz", () => {
  const f = (claim: string) => providerCount([{ claim, source_ids: ["s1"] }]).count;
  assert.equal(f("yaklaşık 20 firma"), 20);
  assert.equal(f("200'den fazla şirket"), 200);
  assert.equal(f("1.200 aktif girişim"), 1200);
  assert.equal(f("over 30 competitors"), 30);
  assert.equal(f("2025 yılında şirket büyüdü"), 0);
  assert.equal(f("%40 firma"), 0);
  assert.equal(f("Pazar 12,5 milyar USD"), 0);
});

// ---------- Patent riski ----------

const patents = (...relations: (string | undefined)[]): TableRow[] =>
  relations.map((relation, i) => ({ title: `Örnek patent ${i + 1}`, relation: relation ?? null, source_id: `p${i + 1}` }));

test("patent riski: same≥2 -> 1, same=1 -> 2, similar -> 3, sadece loose -> 4, yok -> 5", () => {
  const cases: [TableRow[], number][] = [
    [patents("same", "same"), 1],
    [patents("same", "same", "loose"), 1],
    [patents("same", "similar"), 2],
    [patents("similar", "loose"), 3],
    [patents("loose", "loose"), 4],
    [[], 5],
  ];
  for (const [rows, value] of cases) assert.equal(patentRiskScore(out(rows), "tr").value, value, JSON.stringify(rows));
});

test("patent riski: kaynak karar veren satırlar; FTO notu; etiketsiz satır 'benzer' sayılır", () => {
  const score = patentRiskScore(out(patents("same", "loose")), "tr");
  assert.deepEqual(score.source_ids, ["p1"]);
  assert.match(score.rationale, /serbest kullanım \(FTO\) analizi değildir/);
  const unlabeled = patentRiskScore(out(patents(undefined)), "tr");
  assert.equal(unlabeled.value, 3);
  assert.equal(unlabeled.labeled, false);
  assert.match(patentRiskScore(out([]), "en").rationale, /not a legal freedom-to-operate/);
});

// ---------- Fon ----------

const grant = (fit: string | undefined, extra: Partial<TableRow> = {}, i = 1): TableRow => ({
  program: `Örnek Program ${i}`,
  fit: fit ?? null,
  deadline_verified: false,
  source_id: `g${i}`,
  ...(extra as TableRow),
});

test("fon: güvenilir ≥2 -> 5, 1 -> 4, uygun ama tarihi doğrulanmamış -> 3, sadece loose -> 2, yok -> 1", () => {
  const cases: [TableRow[], number][] = [
    [[grant("direct", { deadline_verified: true }, 1), grant("general", { rolling: true }, 2)], 5],
    [[grant("direct", { deadline_verified: true }, 1), grant("general", {}, 2)], 4],
    [[grant("general", { rolling: true }, 1)], 4],
    [[grant("direct", {}, 1), grant("general", {}, 2)], 3],
    [[grant("loose", { deadline_verified: true }, 1)], 2], // uzaktan uygun: tarih doğrulanmış olsa da güvenilir sayılmaz
    [[grant("loose", { rolling: true }, 1), grant("loose", {}, 2)], 2],
    [[], 1],
  ];
  for (const [rows, value] of cases) assert.equal(fundingScore(out(rows), "tr").value, value, JSON.stringify(rows));
});

test("fon: kaynak güvenilir satırların; etiketsiz program 'general' sayılır", () => {
  const rows = [grant("direct", { deadline_verified: true }, 1), grant("general", {}, 2), grant("loose", {}, 3)];
  const score = fundingScore(out(rows), "tr");
  assert.equal(score.value, 4);
  assert.deepEqual(score.source_ids, ["g1"]);
  assert.match(score.rationale, /1 güvenilir uygun program/);
  const unlabeled = fundingScore(out([grant(undefined, { deadline_verified: true })]), "tr");
  assert.equal(unlabeled.value, 4);
  assert.equal(unlabeled.labeled, false);
  assert.equal(codeScore("funding", out([]), "tr").rationale, "Uygun program bulunamadı → 1/5.");
});

test("rolling: yıl boyu açık ifadesi kaynak metninde geçmeli", () => {
  assert.equal(rollingInText("Başvurular yıl boyunca alınmaktadır."), true);
  assert.equal(rollingInText("Program sürekli açık çağrı şeklindedir."), true);
  assert.equal(rollingInText("Applications are accepted on a rolling basis."), true);
  assert.equal(rollingInText("Başvurular 31 Aralık 2026'ya kadar alınır."), false);
});

// ---------- Üst sınırlar ----------

const marketOut = (url: string): AgentOutput => ({
  agent: "market",
  mode: "scan",
  status: "ok",
  errors: [],
  findings: [{ claim: "Örnek pazar bulgusu", source_ids: ["m1"] }],
  sources: [src("m1", url)],
  score: { criterion: "market", value: 5, rationale: "örnek", source_ids: ["m1"] },
  confidence: "medium",
  cost_usd: 0,
});
const competitorsOut = (direct: boolean): AgentOutput => ({
  ...marketOut("https://example.com/c1"),
  agent: "competitors",
  table: [{ name: "Örnek Rakip", direct, source_id: "m1" }],
  score: { criterion: "competition", value: 3, rationale: "örnek", source_ids: ["m1"] },
});
const team = { team_resources: "2 kurucu, 1 yazılımcı (örnek)" };
const cap = (criterion: "market" | "differentiation" | "feasibility", value: number, outputs: AgentOutput[], definition = team) =>
  applyCap({ criterion, value, rationale: "Model gerekçesi." }, { outputs, definition }, "tr");

test("pazar üst sınırı: A/B kaynak yoksa en fazla 3; varsa yok", () => {
  assert.equal(marketHasStrongSource(marketOut("https://www.hurriyet.com.tr/x")), false);
  const news = cap("market", 5, [marketOut("https://www.hurriyet.com.tr/x")]);
  assert.equal(news.score.value, 3);
  assert.equal(news.capped, true);
  assert.equal(news.score.rationale, "Model gerekçesi. (üst sınır 3: pazar bulgularında resmî/araştırma kaynağı yok)");
  assert.equal(cap("market", 5, [marketOut("https://data.tuik.gov.tr/x")]).score.value, 5);
  assert.equal(cap("market", 5, [marketOut("https://www.statista.com/x")]).score.value, 5);
  // Sınırın altındaki puan değişmez, not eklenmez
  const low = cap("market", 2, [marketOut("https://example.com/x")]);
  assert.deepEqual([low.score.value, low.capped, low.score.rationale], [2, false, "Model gerekçesi."]);
});

test("farklılaşma üst sınırı: doğrudan rakip yoksa en fazla 4", () => {
  assert.equal(cap("differentiation", 5, [competitorsOut(false)]).score.value, 4);
  assert.equal(cap("differentiation", 5, []).score.value, 4);
  assert.equal(cap("differentiation", 5, [competitorsOut(true)]).score.value, 5);
});

test("yapılabilirlik üst sınırı: ekip 'Belirtilmedi' ya da boşsa en fazla 4", () => {
  for (const team_resources of ["Belirtilmedi", "Not specified", "", "  "]) {
    const r = cap("feasibility", 5, [], { team_resources });
    assert.equal(r.score.value, 4, JSON.stringify(team_resources));
    assert.match(r.score.rationale, /ekip bilgisi belirtilmedi/);
  }
  assert.equal(cap("feasibility", 5, []).score.value, 5);
});

// ---------- Ortak ölçüt metni ----------

test("ölçüt metni tek yerde: 5 seviye; rekabette 5 kullanılmaz; ön eleme aynı metni okur", () => {
  for (const c of SCORE_CRITERIA) {
    assert.equal(RUBRIC[c].levels.length, 5);
    assert.ok(rubricGuide(c).length > 20);
  }
  assert.doesNotMatch(rubricGuide("competition"), /not used/);
  const prompt = prescreenSystemPrompt("tr");
  for (const c of SCORE_CRITERIA) assert.ok(prompt.includes(rubricGuide(c)), c);
});
