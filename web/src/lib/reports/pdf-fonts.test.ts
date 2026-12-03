import { test } from "node:test";
import assert from "node:assert/strict";
import { createElement as h } from "react";
import { Document, Page, renderToBuffer, Text } from "@react-pdf/renderer";
import { getDocument } from "pdfjs-dist/legacy/build/pdf.mjs";
import { PDF_FONT_FAMILY, preparePdfFonts } from "./pdf-fonts.ts";

// Metinler ÖRNEKTİR. Hata süreç içinde sıraya bağlıdır: sadece "İ" içeren bir
// belge önce üretilince bileşeni "I" font önbelleğine karakter kodu boş girer.
const SAMPLES = ["İstanbul", "Implementation", "Işık", "ğüşıöç ĞÜŞİÖÇ"];
const STYLES = [
  { fontWeight: 400, fontStyle: "normal" },
  { fontWeight: 700, fontStyle: "normal" },
  { fontWeight: 400, fontStyle: "italic" },
  { fontWeight: 700, fontStyle: "italic" },
] as const;

async function extractLines(style: (typeof STYLES)[number]): Promise<string[]> {
  await preparePdfFonts();
  await renderToBuffer(
    h(Document, null, h(Page, { style: { fontFamily: PDF_FONT_FAMILY } }, h(Text, { style }, "İ"))),
  );
  const pdf = await renderToBuffer(
    h(
      Document,
      null,
      h(
        Page,
        { style: { fontFamily: PDF_FONT_FAMILY, fontSize: 12, padding: 40 } },
        ...SAMPLES.map((sample) => h(Text, { key: sample, style }, sample)),
      ),
    ),
  );
  const doc = await getDocument({ data: new Uint8Array(pdf), useSystemFonts: false, verbosity: 0 }).promise;
  const content = await (await doc.getPage(1)).getTextContent();
  await doc.destroy();
  return content.items.flatMap((item) => ("str" in item && item.str.trim() ? [item.str] : []));
}

for (const style of STYLES) {
  test(`PDF metni aynen çıkar: ağırlık ${style.fontWeight}, ${style.fontStyle}`, async () => {
    assert.deepEqual(await extractLines(style), SAMPLES);
  });
}

test("ikinci üretimde de eşleme bozulmaz (font önbelleği süreç boyunca paylaşılır)", async () => {
  assert.deepEqual(await extractLines(STYLES[1]), SAMPLES);
});

test("uzun metin sözcük ortasından değil, boşluklardan kırılır", async () => {
  await preparePdfFonts();
  const sentence = "Küçük kafe fikri office significant fırınların gün sonu kalan ürünlerini indirimli satması önemli bir fırsat sunmaktadır";
  const pdf = await renderToBuffer(
    h(Document, null, h(Page, { size: [150, 300], style: { fontFamily: PDF_FONT_FAMILY, fontSize: 10, padding: 10 } }, h(Text, null, sentence))),
  );
  const doc = await getDocument({ data: new Uint8Array(pdf), useSystemFonts: false, verbosity: 0 }).promise;
  const content = await (await doc.getPage(1)).getTextContent();
  await doc.destroy();
  const lines = content.items.flatMap((item) => ("str" in item && item.str.trim() ? [item.str.trim()] : []));
  assert.ok(lines.length > 2);
  const expected = new Set(sentence.split(" "));
  for (const word of lines.join(" ").split(/\s+/)) assert.ok(expected.has(word), `bölünmüş sözcük: ${word}`);
});

// es/ru raporlar: Kiril ve İspanyolca harfler de aynen çıkmalı. "Й" ve "ё"
// bileşik gliflerdir (И + breve, е + iki nokta); önce onlar çizilince aynı tuzak.
// Metinler ÖRNEKTİR.
const CYRILLIC = ["Отчёт о реализуемости", "Йошкар-Ола", "ИЙ ее ЕЁ", "Investigación ñandú ¿Qué?"];

test("Kiril ve İspanyolca metin aynen çıkar (ru/es raporlar)", async () => {
  await preparePdfFonts();
  await renderToBuffer(h(Document, null, h(Page, { style: { fontFamily: PDF_FONT_FAMILY } }, h(Text, null, "Йё"))));
  const pdf = await renderToBuffer(
    h(
      Document,
      null,
      h(
        Page,
        { style: { fontFamily: PDF_FONT_FAMILY, fontSize: 12, padding: 40 } },
        ...CYRILLIC.map((sample) => h(Text, { key: sample }, sample)),
      ),
    ),
  );
  const doc = await getDocument({ data: new Uint8Array(pdf), useSystemFonts: false, verbosity: 0 }).promise;
  const content = await (await doc.getPage(1)).getTextContent();
  await doc.destroy();
  assert.deepEqual(content.items.flatMap((item) => ("str" in item && item.str.trim() ? [item.str] : [])), CYRILLIC);
});
