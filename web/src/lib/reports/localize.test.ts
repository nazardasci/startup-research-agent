import { test } from "node:test";
import assert from "node:assert/strict";
import { z } from "zod";
import { localizeContent, localizeWithTexts, pdfPathFor } from "./localize.ts";

// Örnek şema ve içerik (ÖRNEK VERİ)
const Schema = z.object({ language: z.enum(["tr", "en"]), summary: z.string() });
const en = { language: "en" as const, summary: "Example summary" };
const tr = { language: "tr" as const, summary: "Örnek özet" };

test("içerik arayüz dilindeyse olduğu gibi döner", () => {
  assert.deepEqual(localizeContent(en, {}, "en", Schema), { content: en, needsTranslation: false });
});

test("başka dildeyse önbellekteki çeviri kullanılır", () => {
  const result = localizeContent(en, { tr: { content: tr, models: ["google/x"] } }, "tr", Schema);
  assert.deepEqual(result, { content: tr, needsTranslation: false });
});

test("çeviri yoksa ya da bozuksa orijinal döner ve çeviri istenir", () => {
  assert.deepEqual(localizeContent(en, null, "tr", Schema), { content: en, needsTranslation: true });
  assert.deepEqual(localizeContent(en, { tr: { content: { summary: 1 } } }, "tr", Schema), {
    content: en,
    needsTranslation: true,
  });
  // Yanlış dil anahtarıyla yazılmış çeviri kabul edilmez
  assert.equal(localizeContent(en, { tr: { content: en } }, "tr", Schema).needsTranslation, true);
});

test("pdfPathFor dil başına yolu verir", () => {
  assert.equal(pdfPathFor({ tr: "u/r.tr.pdf" }, "tr"), "u/r.tr.pdf");
  assert.equal(pdfPathFor({ tr: "u/r.tr.pdf" }, "en"), null);
  assert.equal(pdfPathFor(null, "tr"), null);
});

test("kısa metin önbelleği yoksa içerik çevrilmiş olsa da çeviri istenir", () => {
  const withoutTexts = { en: { content: en } };
  assert.equal(localizeWithTexts(tr, withoutTexts, "en", Schema).needsTranslation, true);
  const withTexts = { en: { content: en, texts: { "Örnek başlık": "Example title" } } };
  const local = localizeWithTexts(tr, withTexts, "en", Schema);
  assert.equal(local.needsTranslation, false);
  assert.equal(local.texts["Örnek başlık"], "Example title");
});

test("içerik arayüz dilindeyse kısa metin çevirisi istenmez", () => {
  assert.deepEqual(localizeWithTexts(tr, {}, "tr", Schema), { content: tr, needsTranslation: false, texts: {} });
});

test("mobilde es/ru yazılmış rapor web'de (tr/en) çevrilir; çeviri önbellekten gelir", async () => {
  const { PreliminaryReportSchema } = await import("@sra/shared");
  const Report = z.object({ language: PreliminaryReportSchema.shape.language, summary: z.string() });
  const ru = { language: "ru" as const, summary: "Пример" };
  const es = { language: "es" as const, summary: "Ejemplo" };
  // İlk açılış: çeviri yok, web tr arayüzünde çeviri ister (translate rotası tr ile çağrılır)
  assert.deepEqual(localizeContent(ru, null, "tr", Report), { content: ru, needsTranslation: true });
  assert.deepEqual(localizeContent(es, {}, "en", Report), { content: es, needsTranslation: true });
  // Çeviri önbelleğe yazıldıktan sonra tekrar çevrilmez
  assert.deepEqual(localizeContent(ru, { tr: { content: tr } }, "tr", Report), { content: tr, needsTranslation: false });
  // Mobil ru arayüzünde orijinal gösterilir
  assert.deepEqual(localizeContent(ru, null, "ru", Report), { content: ru, needsTranslation: false });
});
