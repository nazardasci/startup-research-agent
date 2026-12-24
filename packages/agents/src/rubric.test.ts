import { test } from "node:test";
import assert from "node:assert/strict";
import type { AgentOutput, TableRow } from "@sra/shared";
import {
  SOURCE_KIND_LABEL,
  SOURCE_TIER_PROMPT_RULE,
  applyCap,
  codeScore,
  competitionScore,
  competitionValue,
  fundingScore,
  marketHasStrongSource,
  patentRiskScore,
  countInClaim,
  fixTierTerms,
  patentRelationOf,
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
  assert.equal(score.rationale, "7 doğrudan rakip bulundu; doğrudan rakip sayısı kullanıldı → 2/5.");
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

test("rekabet: provider_count etiketli bulgudaki sağlayıcı sayısı doğrudan sayıyı geçerse o kullanılır", () => {
  const findings = [{ claim: "Türkiye'de 200+ şirket bu alanda hizmet veriyor", value: 200, unit: "şirket", source_ids: ["m1"], provider_count: true as const }];
  const score = competitionScore(out(competitors(2), findings), "tr");
  assert.equal(score.value, 1);
  assert.equal(score.detail.n, 200);
  assert.deepEqual(score.source_ids, ["c1", "c2", "m1"]);
  assert.equal(score.rationale, "2 doğrudan rakip; rakip bulgusunda kaynakta 200 sağlayıcı geçiyor. Sağlayıcı sayısı kullanıldı → 1/5.");
  // Etiketsiz bulgu sayılmaz (ör. müşteri ya da başka pazar)
  const unlabeled = competitionScore(out(competitors(2), [{ ...findings[0], provider_count: undefined }]), "tr");
  assert.equal(unlabeled.value, 4);
  assert.equal(unlabeled.detail.providers, 0);
});

test("rekabet: pazar ajanının bulgusundaki '200+ firma' da sayılır -> 1; gerekçe pazar bulgusunu söyler", () => {
  const market: AgentOutput = {
    agent: "market",
    mode: "scan",
    status: "ok",
    errors: [],
    findings: [{ claim: "Türkiye'de 200+ firma drone ilaçlama hizmeti veriyor", value: 200, source_ids: ["m1"], provider_count: true }],
    sources: [src("m1", "https://www.tarimorman.gov.tr/x")],
    score: { criterion: "market", value: 4, rationale: "örnek", source_ids: ["m1"] },
    confidence: "medium",
    cost_usd: 0,
  };
  const score = codeScore("competition", out(competitors(3)), "tr", [market]);
  assert.equal(score.value, 1);
  assert.equal(score.detail.provider_from_market, 1);
  assert.match(score.rationale, /pazar bulgusunda kaynakta 200 sağlayıcı geçiyor\. Sağlayıcı sayısı kullanıldı/);
  assert.ok(score.source_ids.includes("m1"), "pazar bulgusunun kaynağı");
  // Diğer ajan verilmezse sadece doğrudan rakipler
  assert.equal(codeScore("competition", out(competitors(3)), "tr").value, 3);
  assert.match(codeScore("competition", out(competitors(3)), "en", [market]).rationale, /a market finding's source mentions 200 providers/);
});

test("countInClaim / providerCount: sayı + sağlayıcı sözcüğü; yıl, yüzde ve alakasız sayılar sayılmaz", () => {
  const f = (claim: string) => providerCount([{ claim, source_ids: ["s1"], provider_count: true }]).count;
  assert.equal(countInClaim("200+ hizmet firması"), 200);
  assert.equal(countInClaim("20 yerel yazılım şirketi"), 20);
  assert.equal(countInClaim("Örnek 2025 yılında hizmet verdi"), 0);
  assert.equal(countInClaim("yaklaşık 20 firma"), 20);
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
  relations.map((relation, i) => ({
    title: `Örnek patent ${i + 1}`,
    relation: relation ?? null,
    relation_reason: relation ? "Örnek gerekçe." : null,
    source_id: `p${i + 1}`,
  }));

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
  assert.equal(news.score.rationale, "Model gerekçesi. (üst sınır 3: pazar bulgularında resmî/araştırma kaynağı yok; yalnızca haber ve şirket sitesi, blog, basın bülteni gibi resmî olmayan kaynaklar var)");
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

test("patent: gerekçesiz 'same' 'similar' sayılır (emin değilse düşük ilişki); gerekçeli same sayılır", () => {
  assert.equal(patentRelationOf({ relation: "same", relation_reason: "Hizmetin rezervasyon yöntemini kapsıyor." }), "same");
  assert.equal(patentRelationOf({ relation: "same", relation_reason: null }), "similar");
  assert.equal(patentRelationOf({ relation: "same", relation_reason: "  " }), "similar");
  assert.equal(patentRelationOf({ relation: "loose" }), "loose");
  const score = patentRiskScore(out([{ title: "Örnek", relation: "same", source_id: "p1" }, ...patents("same").map((r) => ({ ...r, source_id: "p2" }))]), "tr");
  assert.equal(score.value, 2, "1 gerekçeli same + 1 gerekçesiz (similar)");
  assert.equal(score.detail.same_without_reason, 1);
  assert.equal(score.detail.with_reason, 1);
});

test("fixTierTerms: iç terim okunur adla; sıradan ifadeler değişmez (tr, en)", () => {
  const tr = (t: string) => fixTierTerms(t, "tr").text;
  const en = (t: string) => fixTierTerms(t, "en").text;
  assert.equal(tr("Pazar verisi tier A kaynaklardan geliyor."), "Pazar verisi resmî kaynaklardan geliyor.");
  assert.equal(tr("A/B kademesindeki kaynaklar büyüme diyor."), "Resmî ve araştırma kaynaklar büyüme diyor.");
  assert.equal(tr("Bu bilgi (tier C) bir habere dayanıyor."), "Bu bilgi (haber) bir habere dayanıyor.");
  assert.equal(tr("Kaynak kademe D."), "Kaynak resmî olmayan kaynak (şirket siteleri, bloglar, basın bültenleri).");
  assert.equal(tr("Bu veri tier C haberlerinden geliyor."), "Bu veri haberlerinden geliyor.");
  assert.equal(en("Tier B reports agree."), "Reports agree.");
  assert.equal(en("Statista (tier B) puts it higher."), "Statista (research report) puts it higher.");
  assert.equal(
    en("Tier-A sources and tier D sources differ."),
    "Official sources and non-official sources (company sites, blogs, press releases) differ.",
  );
  assert.equal(en("An A-tier source confirms it."), "An official source confirms it.");
  for (const text of ["This is a tier of the market.", "A tier system exists.", "A tier-1 supplier.", "Kademe kademe büyüme.", "B2B pazar kademeli büyüyor.", "Plan A ve B hazır."]) {
    assert.deepEqual(fixTierTerms(text, "en"), { text, changed: false }, text);
  }
  assert.equal(fixTierTerms("Datos de tier A.", "es").text, "Datos de fuente oficial.");
});

test("belirsiz 'other sources' / 'diğer kaynaklar' açık ifadeyle; C 'haber'; belirli kaynaklar değişmez", () => {
  const tr = (t: string) => fixTierTerms(t, "tr").text;
  const en = (t: string) => fixTierTerms(t, "en").text;
  assert.equal(
    en("Market numbers come only from news and other sources. Other sources also say so."),
    "Market numbers come only from news and non-official sources (company sites, blogs, press releases). Non-official sources also say so.",
  );
  assert.equal(en("Another source says it is growing."), "A non-official source (company sites, blogs, press releases) says it is growing.");
  assert.equal(
    tr("Rakamlar sadece haber ve diğer kaynaklardan geliyor."),
    "Rakamlar sadece haber ve resmî olmayan kaynaklardan (şirket siteleri, bloglar, basın bültenleri) geliyor.",
  );
  assert.equal(tr("Pazar verisi tier C kaynaklardan."), "Pazar verisi haber kaynaklardan.");
  // Açıklama zaten varsa tekrar eklenmez; belirleyiciyle (belirli kaynaklar) dokunulmaz
  for (const text of [
    "Only non-official sources (company sites, blogs, press releases) were found.",
    "The other sources agree; two other sources too.",
  ]) {
    assert.deepEqual(fixTierTerms(text, "en"), { text, changed: false }, text);
  }
  for (const text of ["Bu diğer kaynaklar ve iki diğer kaynak.", "Yalnızca şirket sitesi gibi resmî olmayan kaynaklar var."]) {
    assert.deepEqual(fixTierTerms(text, "tr"), { text, changed: false }, text);
  }
  // Prompt kuralı: belirsiz ifade yasak, açık ifade verilir
  assert.match(SOURCE_TIER_PROMPT_RULE, /non-official sources \(company sites, blogs, press releases\)/);
  assert.match(SOURCE_TIER_PROMPT_RULE, /resmî olmayan kaynaklar \(şirket siteleri, bloglar, basın bültenleri\)/);
  assert.equal(SOURCE_KIND_LABEL.en.D, "non-official source");
  assert.equal(SOURCE_KIND_LABEL.tr.C, "haber");
});
