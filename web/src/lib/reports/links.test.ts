import { test } from "node:test";
import assert from "node:assert/strict";
import { isSearchServiceUrl, officialUrl } from "./links.ts";

// Adresler ÖRNEKTİR.
test("arama servisi adresleri elenir", () => {
  for (const url of [
    "https://tavily.com/x",
    "https://app.tavily.com/",
    "https://www.bing.com/search?q=a",
    "https://www.google.com/search?q=a",
  ]) {
    assert.equal(isSearchServiceUrl(url), true, url);
    assert.equal(officialUrl(url), null);
  }
});

test("kurum adresleri ve benzer adlı alan adları korunur", () => {
  for (const url of ["https://www.kosgeb.gov.tr/", "https://nottavily.com/", "https://www.google.com/maps/place/x"]) {
    assert.equal(officialUrl(url), url);
  }
});
