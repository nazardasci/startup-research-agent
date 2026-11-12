import { test } from "node:test";
import assert from "node:assert/strict";
import { clampScore, getScoreBand } from "./score.ts";

test("puan bandı sınırları", () => {
  assert.equal(getScoreBand(100), "good");
  assert.equal(getScoreBand(70), "good");
  assert.equal(getScoreBand(69.99), "medium");
  assert.equal(getScoreBand(40), "medium");
  assert.equal(getScoreBand(39), "weak");
  assert.equal(getScoreBand(0), "weak");
});

test("clampScore 0-100 dışını sınırlar ve yuvarlar", () => {
  assert.equal(clampScore(72.4), 72);
  assert.equal(clampScore(-5), 0);
  assert.equal(clampScore(140), 100);
  assert.equal(clampScore(Number.NaN), 0);
});
