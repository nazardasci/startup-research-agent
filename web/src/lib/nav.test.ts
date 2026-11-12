import { test } from "node:test";
import assert from "node:assert/strict";
import { getActiveNav } from "./nav.ts";

test("Yeni fikir sadece /ideas/new'de aktif", () => {
  assert.equal(getActiveNav("/ideas/new"), "newIdea");
});

test("Raporlarım liste, fikir ve rapor sayfalarında aktif", () => {
  for (const path of ["/ideas", "/ideas/abc-123", "/reports/abc-123"]) {
    assert.equal(getActiveNav(path), "myReports", path);
  }
});

test("diğer sayfalarda aktif öğe yok", () => {
  for (const path of ["/", "/login", "/ideasx", "/reports"]) {
    assert.equal(getActiveNav(path), null, path);
  }
});
