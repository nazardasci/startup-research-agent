import { test } from "node:test";
import assert from "node:assert/strict";
import { getActiveNav, navItemsFor } from "./nav.ts";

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

test("Ayarlar", () => {
  assert.equal(getActiveNav("/settings"), "settings");
});

test("diğer sayfalarda aktif öğe yok", () => {
  for (const path of ["/", "/login", "/ideasx", "/reportsx", "/settingsx"]) {
    assert.equal(getActiveNav(path), null, path);
  }
});

test("Toplu değerlendirme: liste, yeni grup ve grup sayfası", () => {
  for (const path of ["/batches", "/batches/new", "/batches/abc-123"]) {
    assert.equal(getActiveNav(path), "batches", path);
  }
  assert.equal(getActiveNav("/batchesx"), null);
});

test("menü: 'Toplu değerlendirme' sadece izinli hesaba görünür", () => {
  assert.ok(!navItemsFor(false).some((item) => item.key === "batches"));
  assert.ok(navItemsFor(true).some((item) => item.key === "batches"));
  assert.deepEqual(
    navItemsFor(false).map((item) => item.key),
    ["ideas", "reports", "settings"],
  );
});
