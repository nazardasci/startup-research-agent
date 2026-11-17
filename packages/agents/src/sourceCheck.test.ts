import { test } from "node:test";
import assert from "node:assert/strict";
import { checkParagraph, checkSentence, parseCitations, splitSentences, summarizeSourceCheck } from "./sourceCheck.ts";

// Kaynak kontrolü testleri. Metinler ÖRNEKTİR.

const known = new Set(["s1", "s2", "s3"]);

test("cümlelere bölme: nokta sonrası referans önceki cümleye eklenir", () => {
  assert.deepEqual(splitSentences("Pazar büyüyor [s1]. Rakipler çok. [s2] Hibe var."), [
    "Pazar büyüyor [s1].",
    "Rakipler çok. [s2]",
    "Hibe var.",
  ]);
  assert.deepEqual(splitSentences("  Tek cümle  "), ["Tek cümle"]);
});

test("referanslar ayrılır: virgül, noktalı virgül, büyük harf, tekrar", () => {
  assert.deepEqual(parseCitations("Pazar 5 milyar USD [s1, S3; s1]."), { text: "Pazar 5 milyar USD.", ids: ["s1", "s3"] });
  assert.deepEqual(parseCitations("Referanssız cümle."), { text: "Referanssız cümle.", ids: [] });
});

test("rakam/yüzde içeren kaynaksız cümle ve bilinmeyen kaynak işaretlenir", () => {
  assert.deepEqual(checkSentence("Pazar yüzde 12 büyüyor [s1].", known), {
    text: "Pazar yüzde 12 büyüyor.",
    source_ids: ["s1"],
    flag: null,
  });
  assert.equal(checkSentence("Pazar %12 büyüyor.", known)?.flag, "unsourced_number");
  assert.equal(checkSentence("Pazar 2025'te büyüdü.", known)?.flag, "unsourced_number");
  // Sayısız ve kaynaksız cümle işaretlenmez
  assert.equal(checkSentence("Öğrenciler ucuz kitap arıyor.", known)?.flag, null);
  // Bilinmeyen id cümleden çıkarılır, cümle işaretlenir
  assert.deepEqual(checkSentence("Rakip çok [s1, s9].", known), {
    text: "Rakip çok.",
    source_ids: ["s1"],
    flag: "unknown_source",
  });
  assert.equal(checkSentence("[s2]", known), null);
});

test("paragraf kontrolü ve özet sayıları", () => {
  const sentences = checkParagraph("Pazar 3 milyar USD [s1]. Büyüme %8. Rakipler [s7] var. Hibe uygun [s2].", known);
  assert.equal(sentences.length, 4);
  assert.deepEqual(summarizeSourceCheck(sentences), {
    sentences: 4,
    flagged: 2,
    unsourced_number: 1,
    unknown_source: 1,
  });
});
