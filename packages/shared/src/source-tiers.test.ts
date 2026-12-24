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

// ---------- Bölge: ABD (region US) ----------

test("US: *.gov ve Google Patents A; *.edu, sektör raporları ve Pew B; ABD haber siteleri C; diğerleri D", () => {
  const us = (url: string) => sourceTier(url, "US");
  for (const url of [
    "https://www.census.gov/x",
    "https://data.bls.gov/x",
    "https://apps.bea.gov/x",
    "https://advocacy.sba.gov/x",
    "https://www.sbir.gov/x",
    "https://www.grants.gov/x",
    "https://seedfund.nsf.gov/x",
    "https://www.nih.gov/x",
    "https://www.uspto.gov/x",
    "https://www.commerce.texas.gov/x", // eyalet
    "https://patents.google.com/patent/US1",
  ]) {
    assert.equal(us(url), "A", url);
  }
  for (const url of ["https://mit.edu/x", "https://www.statista.com/x", "https://www.pewresearch.org/x", "https://www.imarcgroup.com/x"]) {
    assert.equal(us(url), "B", url);
  }
  for (const url of ["https://www.reuters.com/x", "https://www.wsj.com/x", "https://techcrunch.com/x", "https://www.cnbc.com/x", "https://apnews.com/x", "https://www.forbes.com/x", "https://www.bloomberg.com/x"]) {
    assert.equal(us(url), "C", url);
  }
  // TR resmî / haber siteleri ABD listesinde yok; g2 / capterra D; sahte .gov D
  for (const url of ["https://www.tuik.gov.tr/x", "https://www.hurriyet.com.tr/x", "https://www.g2.com/x", "https://www.capterra.com/x", "https://census.gov.evil.com/x", "https://example.com/x"]) {
    assert.equal(us(url), "D", url);
  }
});

test("TR davranışı değişmedi: bölge verilmezse TR listesi; .gov TR'de D, pewresearch TR'de D", () => {
  assert.equal(sourceTier("https://www.tuik.gov.tr/x"), "A");
  assert.equal(sourceTier("https://www.tuik.gov.tr/x", "TR"), "A");
  assert.equal(sourceTier("https://www.census.gov/x"), "D");
  assert.equal(sourceTier("https://www.pewresearch.org/x"), "D");
});
