import { test } from "node:test";
import assert from "node:assert/strict";
import { MockLanguageModelV4 } from "ai/test";
import { z } from "zod";
import { detectLanguage, generateObjectInLanguage, isWrongLanguage, languageInstruction } from "./language.ts";

// Dil kontrolü testleri. Metinler ÖRNEKTİR.

const TR = "Küresel ikinci el kitap pazarı büyüyor ve öğrenciler için daha uygun fiyatlı bir seçenek olarak öne çıkıyor.";
const EN = "The global used textbook market is growing and is seen as a cheaper option for students in the region.";

test("dil tahmini: Türkçe, İngilizce, kısa metin bilinmiyor", () => {
  assert.equal(detectLanguage([TR]).language, "tr");
  assert.equal(detectLanguage([EN]).language, "en");
  assert.equal(detectLanguage(["Chegg", "BUUK"]).language, "unknown");
  // Türkçe metinde İngilizce ürün adı geçmesi dili değiştirmez
  assert.equal(detectLanguage([`${TR} Chegg ve VitalSource gibi platformlar var.`]).language, "tr");
  assert.equal(isWrongLanguage([EN], "tr"), true);
  assert.equal(isWrongLanguage([TR], "tr"), false);
  assert.equal(isWrongLanguage(["Quillo"], "en"), false);
});

test("dil talimatı hedef dili ve çevrilmeyecekleri söyler", () => {
  assert.match(languageInstruction("tr"), /ONLY in Turkish/);
  assert.match(languageInstruction("en"), /ONLY in English/);
  assert.match(languageInstruction("tr"), /patent numbers/);
});

function sequenceModel(texts: string[]) {
  const prompts: string[] = [];
  const model = new MockLanguageModelV4({
    doGenerate: async (options) => {
      prompts.push(JSON.stringify(options.prompt));
      const text = texts[Math.min(prompts.length - 1, texts.length - 1)];
      return {
        content: [{ type: "text", text: JSON.stringify({ summary: text }) }],
        finishReason: { unified: "stop", raw: undefined },
        usage: {
          inputTokens: { total: 1, noCache: 1, cacheRead: undefined, cacheWrite: undefined },
          outputTokens: { total: 1, text: 1, reasoning: undefined },
        },
        warnings: [],
      };
    },
  });
  return { model, prompts };
}

const schema = z.object({ summary: z.string() });
const run = (model: MockLanguageModelV4) =>
  generateObjectInLanguage<{ summary: string }>({
    model,
    schema,
    instructions: "örnek",
    prompt: "örnek fikir",
    locale: "tr",
    texts: (o) => [o.summary],
  });

test("doğru dildeyse tek çağrı; yanlış dildeyse aynı model bir kez yeniden yazar", async () => {
  const ok = sequenceModel([TR]);
  assert.deepEqual(await run(ok.model), { output: { summary: TR }, rewritten: "no" });
  assert.equal(ok.prompts.length, 1);

  const fixed = sequenceModel([EN, TR]);
  assert.deepEqual(await run(fixed.model), { output: { summary: TR }, rewritten: "yes" });
  assert.equal(fixed.prompts.length, 2);
  assert.match(fixed.prompts[1], /Rewrite the SAME answer/);

  const stubborn = sequenceModel([EN, EN]);
  const result = await run(stubborn.model);
  assert.equal(result.rewritten, "failed");
  assert.equal(stubborn.prompts.length, 2, "en fazla bir yeniden yazma");
});

// es/ru raporlar (mobil arayüz İspanyolca/Rusça). Metinler ÖRNEKTİR.
const ES = "El mercado global de libros de texto usados está creciendo y los estudiantes lo ven como una opción más barata en la región.";
const RU = "Мировой рынок подержанных учебников растёт, и студенты считают его более дешёвым вариантом в своём регионе.";

test("dil tahmini: İspanyolca ve Rusça; yanlış dil yakalanır", () => {
  assert.equal(detectLanguage([ES]).language, "es");
  assert.equal(detectLanguage([RU]).language, "ru");
  // Rusça metinde Latin harfli ürün adı geçmesi dili değiştirmez
  assert.equal(detectLanguage([`${RU} Платформы Chegg и VitalSource уже есть.`]).language, "ru");
  assert.equal(isWrongLanguage([EN], "es"), true);
  assert.equal(isWrongLanguage([TR], "ru"), true);
  assert.equal(isWrongLanguage([ES], "es"), false);
  assert.equal(isWrongLanguage([RU], "ru"), false);
  // Önceki dillerin tahmini bozulmadı
  assert.equal(detectLanguage([TR]).language, "tr");
  assert.equal(detectLanguage([EN]).language, "en");
});

test("dil talimatı: İspanyolca ve Rusça", () => {
  assert.match(languageInstruction("es"), /ONLY in Spanish/);
  assert.match(languageInstruction("ru"), /ONLY in Russian/);
});
