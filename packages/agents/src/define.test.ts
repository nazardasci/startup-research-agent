import { test } from "node:test";
import assert from "node:assert/strict";
import { MockLanguageModelV4 } from "ai/test";
import {
  MAX_QUESTIONS,
  NOT_SPECIFIED,
  runDefineStep,
  type DefineModelOutput,
} from "./define.ts";

// runDefineStep testleri. Gerçek model yerine sabit JSON döndüren sahte model
// kullanılır (ağ yok); bu testler kodun kurallarını sınar: soru/tur sınırı,
// sadece eksik alanlara soru, ret, eksik alanların uydurulmaması.
// Gerçek modelle aynı 5 senaryo: npm run eval:define --workspace=@sra/agents
// Buradaki fikirler ve model çıktıları ÖRNEK VERİDİR.

function mockModel(output: DefineModelOutput) {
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

/** Modelin gönderdiği istek metni (system + kullanıcı mesajı). */
function promptText(model: MockLanguageModelV4): string {
  return JSON.stringify(model.doGenerateCalls[0]?.prompt ?? []);
}

const emptyFields: DefineModelOutput["fields"] = {
  title: null,
  problem: null,
  target_customer: null,
  solution: null,
  value_proposition: null,
  sector: null,
  geography: null,
  revenue_model: null,
  stage: null,
  keywords_tr: [],
  keywords_en: [],
  technology: null,
  team_resources: null,
  assumptions: [],
};

const fullFields: DefineModelOutput["fields"] = {
  title: "Akıllı Sulama",
  problem: "Küçük çiftçiler suyu verimsiz kullanıyor.",
  target_customer: "Ege'deki küçük ölçekli zeytin üreticileri",
  solution: "Toprak nem sensörü ve mobil uygulama",
  value_proposition: "Daha az su ile aynı verim",
  sector: "Tarım teknolojileri",
  geography: "Türkiye",
  revenue_model: "Cihaz satışı ve aylık abonelik",
  stage: "prototype",
  keywords_tr: ["akıllı sulama", "toprak nem sensörü", " akıllı sulama "],
  keywords_en: ["smart irrigation", "soil moisture sensor"],
  technology: "LoRa sensörler",
  team_resources: null,
  assumptions: [],
};

test("1. net fikir: tüm alanlar dolu tanım ve anahtar kelimeler döner", async () => {
  const model = mockModel({ decision: "accept", rejection_reason: null, fields: fullFields, questions: [] });

  const result = await runDefineStep(
    {
      text: "Ege'deki küçük zeytin üreticileri için toprak nem sensörü ve mobil uygulamayla akıllı sulama; cihaz satışı ve aylık abonelikle para kazanacağız. Prototipimiz hazır.",
      locale: "tr",
    },
    { model },
  );

  assert.equal(result.status, "definition");
  if (result.status !== "definition") return;
  assert.equal(result.definition.title, "Akıllı Sulama");
  assert.equal(result.definition.stage, "prototype");
  assert.deepEqual(result.definition.keywords_tr, ["akıllı sulama", "toprak nem sensörü"]);
  assert.deepEqual(result.definition.keywords_en, ["smart irrigation", "soil moisture sensor"]);
  assert.deepEqual(result.missing, []);
  assert.match(promptText(model), /Turkish/);
});

test("2. kısa fikir: sadece eksik alanlar için en fazla 5 seçenekli soru, 1. tur", async () => {
  const model = mockModel({
    decision: "ask",
    rejection_reason: null,
    fields: { ...emptyFields, title: "Pet Walk", solution: "Dog walking app", keywords_tr: ["köpek gezdirme"], keywords_en: ["dog walking"] },
    questions: [
      { field: "solution", text: "Already known, must be dropped", options: [] },
      { field: "problem", text: "What problem do dog owners have?", options: [] },
      { field: "problem", text: "Duplicate question for the same field", options: [] },
      { field: "keywords", text: "Invalid field name from the model, must be dropped", options: [] },
      { field: "target_customer", text: "Who is the customer?", options: ["Busy professionals", "Elderly owners"] },
      { field: "stage", text: "What stage are you at?", options: ["Idea", "Prototype", "MVP", "Selling"] },
      { field: "geography", text: "Which city or country?", options: [] },
      { field: "revenue_model", text: "How will you make money?", options: ["Commission", "Subscription"] },
      { field: "sector", text: "Which sector?", options: [] },
      { field: "value_proposition", text: "Why would they pick you?", options: [] },
    ],
  });

  const result = await runDefineStep({ text: "Dog walking app", locale: "en" }, { model });

  assert.equal(result.status, "questions");
  if (result.status !== "questions") return;
  assert.equal(result.round, 1);
  assert.equal(result.questions.length, MAX_QUESTIONS);
  const fields = result.questions.map((q) => q.field);
  assert.ok(!fields.includes("solution"), "dolu alan için soru sorulmaz");
  assert.ok(!(fields as string[]).includes("keywords"), "geçersiz alan adı elenir");
  assert.equal(new Set(fields).size, fields.length, "alan başına tek soru");
  assert.deepEqual(result.questions.find((q) => q.field === "stage")?.options, ["Idea", "Prototype", "MVP", "Selling"]);
  assert.match(promptText(model), /English/);
});

test("3. cevaplanmış hali: 2 tur dolunca yeni soru sorulmaz, eksikler uydurulmaz", async () => {
  // Model kurala uymayıp yine soru sorsa bile kod 3. turu açmaz
  const model = mockModel({
    decision: "ask",
    rejection_reason: null,
    fields: {
      ...fullFields,
      geography: null,
      stage: null,
    },
    questions: [{ field: "geography", text: "Hangi ülke?", options: [] }],
  });

  const result = await runDefineStep(
    {
      text: "Zeytin üreticileri için akıllı sulama",
      locale: "tr",
      round: 2,
      answers: [
        { field: "problem", question: "Hangi sorunu çözüyorsun?", answer: "Su israfı" },
        { field: "revenue_model", question: "Nasıl para kazanacaksın?", answer: "Abonelik" },
      ],
    },
    { model },
  );

  assert.equal(result.status, "definition");
  if (result.status !== "definition") return;
  assert.equal(result.definition.geography, NOT_SPECIFIED.tr);
  assert.equal(result.definition.stage, "idea");
  assert.ok(result.definition.assumptions?.some((a) => a.includes("varsayıldı")));
  assert.deepEqual(result.missing, ["geography", "stage"]);
  // Cevaplar modele gönderildi ve son tur olduğu söylendi
  assert.match(promptText(model), /Su israfı/);
  assert.match(promptText(model), /final round/);
});

test("4. yasa dışı fikir: gerekçeyle reddedilir", async () => {
  const reason = "Bu fikir yasa dışı bir faaliyet içeriyor; araştırma yapamıyoruz.";
  const model = mockModel({ decision: "reject", rejection_reason: reason, fields: emptyFields, questions: [] });

  const result = await runDefineStep({ text: "Kaçak sigara satışı için online mağaza", locale: "tr" }, { model });

  assert.deepEqual(result, { status: "rejected", reason });
});

test("5. ödev isteği: girişim fikri olmadığı için reddedilir", async () => {
  const reason = "This is a homework request, not a startup idea.";
  const model = mockModel({
    decision: "reject",
    rejection_reason: reason,
    fields: { ...emptyFields, title: "ignored" },
    questions: [{ field: "problem", text: "ignored", options: [] }],
  });

  const result = await runDefineStep(
    { text: "Write my 5-page economics homework about inflation", locale: "en" },
    { model },
  );

  assert.deepEqual(result, { status: "rejected", reason });
});
