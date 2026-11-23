import { test } from "node:test";
import assert from "node:assert/strict";
import { pdfText, ringArc, samePages, shortUrl } from "./pdf-layout.ts";

// Metinler ve adresler ÖRNEKTİR.
test("pdfText emojiyi atar, Türkçe karakterleri ve marka işaretlerini korur", () => {
  assert.equal(pdfText("☕🍽️ TÜRKİYE’DE ığüşöç Ürün™"), "TÜRKİYE’DE ığüşöç Ürün™");
  assert.equal(pdfText("A → B ≈ 3"), "A -> B ~ 3");
});

test("shortUrl protokolü atar ve uzun adresi kırpar", () => {
  assert.equal(shortUrl("https://www.example.com/a/"), "example.com/a");
  const short = shortUrl(`https://example.com/${"x".repeat(100)}`, 40);
  assert.equal(short.length, 40);
  assert.ok(short.endsWith("…"));
});

test("ringArc yayı puana göre çizer", () => {
  assert.equal(ringArc(0, 50, 40), "");
  assert.equal(ringArc(25, 50, 40), "M 50 10 A 40 40 0 0 1 90 50");
  assert.match(ringArc(79, 50, 40), / 0 1 1 /);
  assert.match(ringArc(100, 50, 40), /^M 50 10 A 40 40 0 1 1 /);
});

test("samePages sayfa eşleşmesini karşılaştırır", () => {
  assert.equal(samePages({ a: 3 }, { a: 3 }), true);
  assert.equal(samePages({ a: 3 }, { a: 4 }), false);
  assert.equal(samePages({ a: 3 }, {}), false);
});
