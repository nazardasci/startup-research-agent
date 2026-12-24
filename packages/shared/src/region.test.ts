import { test } from "node:test";
import assert from "node:assert/strict";
import { LEGACY_MARKET_REGION, marketRegionOf, MARKET_REGIONS, REGION_PROFILES, regionProfile } from "./region.ts";
import { SOURCE_TIER_RULES } from "./source-tiers.ts";

test("bölge profilleri: TR ve US; bilinmeyen / boş değer TR (eski kayıtlar)", () => {
  assert.deepEqual(MARKET_REGIONS, ["TR", "US"]);
  assert.equal(LEGACY_MARKET_REGION, "TR");
  for (const value of [undefined, null, "", "DE", 3]) assert.equal(marketRegionOf(value), "TR");
  assert.equal(marketRegionOf("US"), "US");
  assert.equal(regionProfile(null).code, "TR");
});

test("TR profili bugünkü listeleri taşır (TÜBİTAK/KOSGEB, TRY, kurum türleri)", () => {
  const tr = REGION_PROFILES.TR;
  assert.equal(tr.currency, "TRY");
  assert.equal(SOURCE_TIER_RULES, tr.source_tiers);
  assert.deepEqual(tr.grant_sources.domains, ["tubitak.gov.tr", "kosgeb.gov.tr"]);
  assert.ok(tr.contact_types.some((c) => c.type === "kosgeb"));
});

test("US profili: USD, hibe alan adları, .gov hostname kontrolü, kurum türleri", () => {
  const us = REGION_PROFILES.US;
  assert.equal(us.currency, "USD");
  assert.deepEqual(us.grant_sources.domains, ["sbir.gov", "grants.gov", "sba.gov", "seedfund.nsf.gov", "nsf.gov", "nih.gov"]);
  assert.deepEqual(us.grant_sources.host_suffixes, ["gov"]);
  assert.deepEqual(
    us.contact_types.map((c) => c.type),
    ["sbdc", "score", "tto", "incubator", "angel_network", "association", "economic_development"],
  );
  assert.deepEqual(us.patent_prefs, { country: "US", number_prefix: "US" });
});
