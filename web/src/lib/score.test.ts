import { test } from "node:test";
import assert from "node:assert/strict";
import { clampScore, getScoreBand } from "./score.ts";

test("puan bandı sınırları: 0-49 zayıf, 50-69 orta, 70-100 iyi", () => {
  assert.equal(getScoreBand(100), "good");
  assert.equal(getScoreBand(70), "good");
  assert.equal(getScoreBand(69.99), "medium");
  assert.equal(getScoreBand(50), "medium");
  assert.equal(getScoreBand(49), "weak");
  assert.equal(getScoreBand(0), "weak");
});

test("clampScore 0-100 dışını sınırlar ve yuvarlar", () => {
  assert.equal(clampScore(72.4), 72);
  assert.equal(clampScore(-5), 0);
  assert.equal(clampScore(140), 100);
  assert.equal(clampScore(Number.NaN), 0);
});
