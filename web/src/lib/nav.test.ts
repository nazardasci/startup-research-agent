import { test } from "node:test";
import assert from "node:assert/strict";
import { getActiveNav } from "./nav.ts";

test("Fikirler: ana panel, yeni fikir ve fikir detayı", () => {
  for (const path of ["/ideas", "/ideas/new", "/ideas/abc-123"]) {
    assert.equal(getActiveNav(path), "ideas", path);
  }
});

test("Raporlar: rapor listesi ve rapor sayfası", () => {
  for (const path of ["/reports", "/reports/abc-123"]) {
    assert.equal(getActiveNav(path), "reports", path);
  }
});

test("diğer sayfalarda aktif öğe yok", () => {
  for (const path of ["/", "/login", "/ideasx", "/reportsx"]) {
    assert.equal(getActiveNav(path), null, path);
  }
});
