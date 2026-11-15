import { test } from "node:test";
import assert from "node:assert/strict";
import { startOfDayIso } from "./day.ts";

test("İstanbul'da günün başlangıcı UTC 21:00 (önceki gün)", () => {
  // İstanbul 15 Kasım 10:00 = UTC 07:00
  assert.equal(startOfDayIso(new Date("2026-11-15T07:00:00Z")), "2026-11-14T21:00:00.000Z");
});

test("UTC'de gece yarısını geçmeden İstanbul'da yeni gün başlar", () => {
  // UTC 14 Kasım 22:30 = İstanbul 15 Kasım 01:30
  assert.equal(startOfDayIso(new Date("2026-11-14T22:30:00Z")), "2026-11-14T21:00:00.000Z");
});

test("başka saat dilimi: UTC", () => {
  assert.equal(startOfDayIso(new Date("2026-11-15T07:00:00Z"), "UTC"), "2026-11-15T00:00:00.000Z");
});
