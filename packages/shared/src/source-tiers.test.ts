import { test } from "node:test";
import assert from "node:assert/strict";
import { isStrongTier, SOURCE_TIER_RULES, sourceTier } from "./source-tiers.ts";

// Kaynak sınıfı adresten, kodla (docs/scoring.md). Adresler ÖRNEKTİR.

test("A: resmî kaynaklar, alt alan adları ve www", () => {
  for (const url of [
    "https://www.tuik.gov.tr/bulten",
    "https://data.tuik.gov.tr/x",
    "https://evds2.tcmb.gov.tr/",
    "https://www.kosgeb.gov.tr/destek",
    "https://tubitak.gov.tr/1512",
    "https://www.sanayi.gov.tr/x", // *.gov.tr
    "https://ec.europa.eu/eurostat/data",
    "https://data.worldbank.org/indicator",
    "https://www.oecd.org/x",
    "https://patents.google.com/patent/US1",
  ]) {
    assert.equal(sourceTier(url), "A", url);
  }
});

test("B: tez.yok.gov.tr (*.gov.tr olsa da), dergipark, üniversiteler, sektör raporları", () => {
  for (const url of [
    "https://tez.yok.gov.tr/UlusalTezMerkezi/x",
    "https://dergipark.org.tr/tr/pub/x",
    "https://www.itu.edu.tr/x",
    "https://mit.edu/x",
    "https://www.statista.com/statistics/1",
    "https://www.imarcgroup.com/x",
    "https://www.mordorintelligence.com/x",
    "https://www.grandviewresearch.com/x",
    "https://www.marketsandmarkets.com/x",
    "https://www.fortunebusinessinsights.com/x",
  ]) {
    assert.equal(sourceTier(url), "B", url);
  }
});

test("C: haber siteleri", () => {
  for (const url of [
    "https://www.aa.com.tr/x",
    "https://www.dunya.com/x",
    "https://www.bloomberght.com/x",
    "https://www.hurriyet.com.tr/x",
    "https://www.milliyet.com.tr/x",
    "https://www.sozcu.com.tr/x",
    "https://www.ntv.com.tr/x",
    "https://www.reuters.com/x",
    "https://www.bloomberg.com/x",
  ]) {
    assert.equal(sourceTier(url), "C", url);
  }
});

test("D: diğer; benzer ama farklı alan adları, eurostat dışı europa.eu, güvensiz adresler", () => {
  for (const url of [
    "https://example.com/rapor",
    "https://notgov.tr/x",
    "https://tuik.gov.tr.evil.com/x", // sonu .gov.tr değil
    "https://fakestatista.com/x",
    "https://europa.eu/youreurope", // eurostat yolu değil
    "https://ec.europa.eu/eurostatistik", // yol öneki tam bölüm değil
    "https://tuik.gov.tr@evil.com/x", // userinfo: güvensiz
    "ftp://tuik.gov.tr/x",
    "not a url",
  ]) {
    assert.equal(sourceTier(url), "D", url);
  }
});

test("isStrongTier sadece A ve B; kurallar listesi tek yerde ve boş değil", () => {
  assert.deepEqual((["A", "B", "C", "D"] as const).map(isStrongTier), [true, true, false, false]);
  assert.ok(SOURCE_TIER_RULES.length > 20);
});
