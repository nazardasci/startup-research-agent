import { test } from "node:test";
import assert from "node:assert/strict";
import type { Criterion, IdeaDefinition, ReportFlag } from "@sra/shared";
import { MAX_IMPROVE_ROUNDS, improveRoundsLeft, isDailyLimitReached } from "./decision.ts";
import { compareReports, definitionChanges, pivotReasons } from "./versions.ts";

// Bütün puanlar ve metinler ÖRNEKTİR.
const CRITERIA: Criterion[] = ["market", "competition", "differentiation", "patent_risk", "funding", "feasibility"];
const report = (score: number, values: number[], flags: ReportFlag[] = []) => ({
  score,
  content: { flags, scores: CRITERIA.map((criterion, i) => ({ criterion, value: values[i] })) },
});
const definition = (patch: Partial<IdeaDefinition> = {}): IdeaDefinition =>
  ({
    title: "Örnek fikir",
    problem: "Örnek problem",
    target_customer: "Örnek müşteri",
    solution: "Örnek çözüm",
    value_proposition: "Örnek değer",
    sector: "Örnek sektör",
    geography: "Türkiye",
    revenue_model: "Abonelik",
    stage: "idea",
    keywords_tr: ["örnek"],
    keywords_en: ["sample"],
    ...patch,
  }) as IdeaDefinition;

test("karşılaştırma: toplam ve kriter farkları, eklenen ve kalkan bayraklar", () => {
  const result = compareReports(
    report(53, [3, 2, 2, 4, 3, 3], ["saturated_market", "low_evidence"]),
    report(68, [3, 3, 4, 3, 3, 4], ["low_evidence", "regulatory"]),
  );
  assert.equal(result.delta, 15);
  assert.deepEqual(result.criteria.map((c) => c.delta), [0, 1, 2, -1, 0, 1]);
  assert.deepEqual(result.flagsAdded, ["regulatory"]);
  assert.deepEqual(result.flagsRemoved, ["saturated_market"]);
});

test("karşılaştırma: ondalık puan farkında kayan nokta artığı kalmaz", () => {
  assert.equal(compareReports(report(53.1, [3, 3, 3, 3, 3, 3]), report(68.3, [3, 3, 3, 3, 3, 3])).delta, 15.2);
});

test("tanım farkı: sadece değişen alanlar, boşluk farkı sayılmaz", () => {
  const changes = definitionChanges(definition(), definition({ solution: "Yeni çözüm", problem: " Örnek problem " }));
  assert.deepEqual(changes, [{ field: "solution", from: "Örnek çözüm", to: "Yeni çözüm" }]);
  assert.deepEqual(definitionChanges(definition(), definition({ keywords_en: ["other"] })), []);
});

const scored = (rationales: Partial<Record<Criterion, [number, string]>>) =>
  CRITERIA.map((criterion) => {
    const [value, rationale] = rationales[criterion] ?? [4, "Genel olumlu değerlendirme."];
    return { criterion, value, rationale };
  });

test("pivot gerekçesi: ortak sözcük varsa ilgili kritere ve bayrağına bağlanır", () => {
  const [reason] = pivotReasons({
    language: "tr",
    flags: ["patent_conflict"],
    pivots: ["Envanter yöntemi patentini aşmak için rezervasyon modeline geç"],
    scores: scored({
      market: [1, "Talep verisi sınırlı."],
      patent_risk: [2, "Envanter yöntemi patentleri çakışma riski taşıyor."],
    }),
  });
  assert.equal(reason.linked, true);
  assert.equal(reason.criterion, "patent_risk");
  assert.equal(reason.flag, "patent_conflict");
});

test("pivot gerekçesi: açıkça anılan konu, rastlantısal ortak sözcüğü geçer", () => {
  const [reason] = pivotReasons({
    language: "tr",
    flags: [],
    pivots: ["Belirli bir cihaz grubuna odaklanarak pazar boyutunu netleştirin"],
    scores: scored({
      market: [1, "Kaynaklarda somut veriler eksik."],
      feasibility: [3, "Cihaz grubu ve pazar belirsizliği var."],
    }),
  });
  assert.equal(reason.linked, true);
  assert.equal(reason.criterion, "market");
});

test("pivot gerekçesi: bağ yoksa uydurmaz, en zayıf kriteri işaretler", () => {
  const [reason] = pivotReasons({
    language: "tr",
    flags: [],
    pivots: ["Kurumsal satışa dön"],
    scores: scored({ funding: [1, "Destek programı bulunamadı."] }),
  });
  assert.equal(reason.linked, false);
  assert.equal(reason.criterion, "funding");
  assert.equal(reason.value, 1);
});

test("tur ve günlük limit sınırları", () => {
  assert.equal(MAX_IMPROVE_ROUNDS, 2); // docs/database.md: en fazla 2 tur
  assert.deepEqual([0, 1, 2, 3].map(improveRoundsLeft), [2, 1, 0, 0]);
  assert.equal(isDailyLimitReached(2, 3), false);
  assert.equal(isDailyLimitReached(3, 3), true);
  assert.equal(isDailyLimitReached(0, 0), true);
});
