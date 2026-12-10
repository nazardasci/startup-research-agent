import { test } from "node:test";
import assert from "node:assert/strict";
import { MockLanguageModelV4 } from "ai/test";
import { MAX_DOCUMENT_CHARS } from "./document.ts";
import { NOT_STATED, prescreenDocument, toCriterionValue, type PrescreenModelOutput } from "./prescreen.ts";
import { computeScore, SCORE_CRITERIA } from "./score.ts";

// Ön eleme testleri. Gerçek model yerine sabit JSON döndüren sahte model
// kullanılır (ağ yok, kota harcanmaz). Belgeler ve çıktılar ÖRNEK VERİDİR.

function mockModel(output: unknown) {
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

const promptText = (model: MockLanguageModelV4) => JSON.stringify(model.doGenerateCalls[0]?.prompt ?? []);

const c = (value: number, rationale = "Örnek gerekçe.", flags: string[] = []) => ({ value, rationale, flags });

const sample: PrescreenModelOutput = {
  scores: {
    market: c(4),
    competition: c(3, "Örnek.", ["Rakipler belirtilmemiş"]),
    differentiation: c(4),
    patent_risk: c(5),
    funding: c(2, "", ["Fon ihtiyacı belirtilmemiş", "fon ihtiyacı belirtilmemiş"]),
    feasibility: c(3),
  },
  value_proposition: "  Örnek değer önerisi ",
  sector: "Tarım teknolojisi",
  geography: null,
  keywords_tr: ["tarım", "Tarım", " ", "lojistik"],
  keywords_en: ["agritech"],
};

test("ön eleme: TEK model çağrısı, sadece belge metni; toplam puanı kod hesaplar", async () => {
  const model = mockModel(sample);
  const result = await prescreenDocument({ text: "ÖRNEK başvuru metni", locale: "tr" }, { model });

  assert.equal(model.doGenerateCalls.length, 1);
  assert.match(promptText(model), /<document>/);
  assert.match(promptText(model), /ÖRNEK başvuru metni/);
  assert.match(promptText(model), /Turkish/);
  // Kod hesabı: mevcut ağırlık formülü (packages/agents/src/score.ts)
  const expected = computeScore(SCORE_CRITERIA.map((criterion) => ({ criterion, value: sample.scores[criterion].value })));
  assert.equal(result.score, expected.score);
  assert.equal(result.band, expected.band);
  // 0.2*75 + 0.2*50 + 0.15*75 + 0.15*100 + 0.1*25 + 0.2*50 = 63.75 -> 64
  assert.equal(result.score, 64);
  assert.equal(result.basis, "document_only");
  assert.deepEqual(
    result.criteria.map((x) => x.criterion),
    SCORE_CRITERIA,
  );
});

test("ön eleme: modelin uydurduğu bir 'toplam' yok sayılır; yalnızca kriterler kullanılır", async () => {
  const model = mockModel({ ...sample, total_score: 99, score: 99 });
  const result = await prescreenDocument({ text: "ÖRNEK metin", locale: "en" }, { model });
  assert.equal(result.score, 64);
});

test("ön eleme: boş gerekçe 'Belgede belirtilmemiş'; bayraklar tekrarsız; eksik alan null kalır", async () => {
  const result = await prescreenDocument({ text: "ÖRNEK metin", locale: "tr" }, { model: mockModel(sample) });
  const funding = result.criteria.find((x) => x.criterion === "funding")!;
  assert.equal(funding.rationale, NOT_STATED.tr);
  assert.deepEqual(funding.flags, ["Fon ihtiyacı belirtilmemiş"]);
  assert.deepEqual(result.flags, ["Rakipler belirtilmemiş", "Fon ihtiyacı belirtilmemiş"]);
  assert.equal(result.definition.value_proposition, "Örnek değer önerisi");
  assert.equal(result.definition.geography, null);
  assert.deepEqual(result.definition.keywords_tr, ["tarım", "lojistik"]);
});

test("ön eleme: kriter değeri 1-5 tam sayıya yuvarlanır ve sınırlanır", () => {
  assert.equal(toCriterionValue(3.6), 4);
  assert.equal(toCriterionValue(0), 1);
  assert.equal(toCriterionValue(9), 5);
  assert.equal(toCriterionValue(Number.NaN), 1);
});

test("ön eleme: tüm kriterler 5 ise 100, 1 ise 0 (kod hesabı)", async () => {
  const all = (value: number) => ({
    ...sample,
    scores: Object.fromEntries(SCORE_CRITERIA.map((k) => [k, c(value)])) as PrescreenModelOutput["scores"],
  });
  assert.equal((await prescreenDocument({ text: "ÖRNEK", locale: "tr" }, { model: mockModel(all(5)) })).score, 100);
  assert.equal((await prescreenDocument({ text: "ÖRNEK", locale: "tr" }, { model: mockModel(all(1)) })).score, 0);
});

test("ön eleme: uzun belge kırpılır ve truncated işaretlenir", async () => {
  const model = mockModel(sample);
  const result = await prescreenDocument({ text: "Örnek paragraf.\n\n".repeat(5000), locale: "tr" }, { model });
  assert.equal(result.truncated, true);
  assert.ok(promptText(model).length < MAX_DOCUMENT_CHARS * 1.5);
});

test("ön eleme: bir kriter eksikse hata (eksik puanla toplam verilmez)", async () => {
  const { market: _omit, ...rest } = sample.scores;
  void _omit;
  await assert.rejects(prescreenDocument({ text: "ÖRNEK", locale: "tr" }, { model: mockModel({ ...sample, scores: rest }) }));
});
