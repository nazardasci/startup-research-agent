import { test } from "node:test";
import assert from "node:assert/strict";
import { MockLanguageModelV4 } from "ai/test";
import { MAX_DOCUMENT_CHARS, summarizeDocument, trimDocumentText, type DocumentModelOutput } from "./document.ts";
import { MAX_IDEA_TEXT_CHARS, MAX_SUMMARY_FIELD_CHARS, summaryToIdeaText } from "./document-summary.ts";

// Belge özeti testleri. Gerçek model yerine sabit JSON döndüren sahte model
// kullanılır (ağ yok). Buradaki belgeler ve model çıktıları ÖRNEK VERİDİR.

function mockModel(output: DocumentModelOutput) {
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

const accepted: DocumentModelOutput = {
  decision: "accept",
  rejection_reason: null,
  title: "  Örnek Girişim  ",
  problem: "Küçük kafeler gıda israfını takip edemiyor.",
  target_customer: "Bağımsız kafeler",
  solution: "Stok ve israf takibi yapan mobil uygulama",
  revenue_model: "Aylık abonelik",
  team: null,
  stage: "prototype",
};

test("özet: tek model çağrısı, tanım adımının alanları, bilinmeyen alan null kalır", async () => {
  const model = mockModel(accepted);
  const result = await summarizeDocument({ text: "ÖRNEK başvuru metni", locale: "tr" }, { model });

  assert.equal(model.doGenerateCalls.length, 1);
  assert.equal(result.status, "summary");
  if (result.status !== "summary") return;
  assert.deepEqual(Object.keys(result.summary).sort(), [
    "problem",
    "revenue_model",
    "solution",
    "stage",
    "target_customer",
    "team",
    "title",
  ]);
  assert.equal(result.summary.title, "Örnek Girişim");
  assert.equal(result.summary.team, null);
  assert.equal(result.summary.stage, "prototype");
  assert.equal(result.truncated, false);
  // Belge veri olarak etiketlenir; dil talimatı verilir
  assert.match(promptText(model), /<document>/);
  assert.match(promptText(model), /Turkish/);
});

test("özet: model uzun yazarsa alan kısaltılır", async () => {
  const model = mockModel({ ...accepted, problem: "a".repeat(2000) });
  const result = await summarizeDocument({ text: "ÖRNEK", locale: "en" }, { model });
  assert.equal(result.status, "summary");
  if (result.status === "summary") assert.equal(result.summary.problem!.length, MAX_SUMMARY_FIELD_CHARS);
});

test("özet: girişim olmayan belge reddedilir", async () => {
  const rejected = await summarizeDocument(
    { text: "ÖRNEK fatura", locale: "en" },
    { model: mockModel({ ...accepted, decision: "reject", rejection_reason: "This is an invoice." }) },
  );
  assert.deepEqual(rejected, { status: "rejected", reason: "This is an invoice." });

  // Model kabul etse bile temel alanların hiçbiri yoksa ret
  const empty = await summarizeDocument(
    { text: "ÖRNEK", locale: "tr" },
    { model: mockModel({ ...accepted, problem: null, solution: "  ", target_customer: null }) },
  );
  assert.equal(empty.status, "rejected");
});

test("özet: uzun belge modele kırpılarak gider", async () => {
  const model = mockModel(accepted);
  const long = `Başlık\n\n${"Uzun paragraf metni burada. ".repeat(3000)}`;
  const result = await summarizeDocument({ text: long, locale: "tr" }, { model });
  assert.equal(result.status === "summary" && result.truncated, true);
  assert.ok(promptText(model).length < MAX_DOCUMENT_CHARS + 10_000);
});

test("kırpma: kısa metin olduğu gibi kalır (sadece boşluklar düzelir)", () => {
  assert.deepEqual(trimDocumentText("a\r\n\r\n\r\n\r\nb  \n"), { text: "a\n\nb", truncated: false });
});

test("kırpma: sınırı aşmaz; baş, özet ve temel bölümler öncelikli tutulur", () => {
  const filler = (label: string) => Array.from({ length: 40 }, (_, i) => `${label} dolgu paragrafı ${i} ${"x".repeat(200)} bitti.`).join("\n\n");
  const doc = [
    "ÖRNEK GİRİŞİM BAŞVURU FORMU",
    "Girişimin adı: Örnek",
    "1. Geçmiş Çalışmalar",
    filler("geçmiş"),
    "2. Yönetici Özeti",
    "ÖZET-İÇERİĞİ: Kafeler için israf takibi.",
    "3. Finansal Tablolar",
    filler("finans"),
    "4. Problem",
    "PROBLEM-İÇERİĞİ: Kafeler israfı ölçemiyor.",
    "5. Ekler",
    filler("ek"),
  ].join("\n\n");
  assert.ok(doc.length > 20_000);

  const { text, truncated } = trimDocumentText(doc, 5000);
  assert.equal(truncated, true);
  assert.ok(text.length <= 5000);
  assert.match(text, /ÖRNEK GİRİŞİM BAŞVURU FORMU/);
  assert.match(text, /ÖZET-İÇERİĞİ/);
  assert.match(text, /PROBLEM-İÇERİĞİ/);
  assert.match(text, /\[…\]/);
  // Belge sırası korunur
  assert.ok(text.indexOf("ÖZET-İÇERİĞİ") < text.indexOf("PROBLEM-İÇERİĞİ"));
  // Ekler (en düşük öncelik, belgenin sonu) dışarıda kalır
  assert.doesNotMatch(text, /ek dolgu paragrafı 39/);
});

test("kırpma: tek dev paragraf da sınıra iner", () => {
  const { text, truncated } = trimDocumentText("y".repeat(100_000));
  assert.equal(truncated, true);
  assert.ok(text.length <= MAX_DOCUMENT_CHARS);
});

test("özetten tanım metni: etiketli satırlar, boş alanlar yazılmaz, sınır uygulanır", () => {
  const text = summaryToIdeaText(
    { title: "Örnek", problem: "İsraf", target_customer: " ", solution: "Uygulama", revenue_model: null, team: null, stage: "mvp" },
    "tr",
  );
  assert.equal(text, "Girişimin adı: Örnek\nProblem: İsraf\nÇözüm: Uygulama\nAşama: mvp");
  assert.match(summaryToIdeaText({ problem: "Waste" }, "en"), /^Problem: Waste$/);

  const long = summaryToIdeaText(
    { problem: "p".repeat(3000), solution: "s".repeat(3000) },
    "en",
  );
  assert.equal(long.length, MAX_IDEA_TEXT_CHARS);
});

test("özet: kullanıcı beklerken düşük akıl yürütme (Gemini thinkingLevel low, Groq low)", async () => {
  const model = mockModel(accepted);
  await summarizeDocument({ text: "ÖRNEK başvuru metni", locale: "tr" }, { model });
  const options = model.doGenerateCalls[0]?.providerOptions as Record<string, Record<string, unknown>> | undefined;
  assert.deepEqual(options?.google, { thinkingConfig: { thinkingLevel: "low" } });
  assert.deepEqual(options?.groq, { reasoningEffort: "low" });
});
