import { test } from "node:test";
import assert from "node:assert/strict";
import type { Criterion } from "@sra/shared";
import { computeScore, SCORE_CRITERIA, SCORE_WEIGHTS, scoreBand } from "./score.ts";

const all = (value: number) => SCORE_CRITERIA.map((criterion) => ({ criterion, value }));

test("ağırlıkların toplamı 1", () => {
  const total = Object.values(SCORE_WEIGHTS).reduce((a, b) => a + b, 0);
  assert.ok(Math.abs(total - 1) < 1e-12);
});

test("hepsi 1 -> 0, hepsi 5 -> 100, hepsi 3 -> 50", () => {
  assert.equal(computeScore(all(1)).score, 0);
  assert.equal(computeScore(all(5)).score, 100);
  assert.equal(computeScore(all(3)).score, 50);
});

test("karışık puan: Σ w × (s−1)/4 × 100, yuvarlanır", () => {
  const values: Record<Criterion, number> = {
    market: 4, // .20 × 75 = 15
    competition: 2, // .20 × 25 = 5
    differentiation: 3, // .15 × 50 = 7.5
    patent_risk: 5, // .15 × 100 = 15
    funding: 1, // .10 × 0 = 0
    feasibility: 4, // .20 × 75 = 15
  };
  const result = computeScore(SCORE_CRITERIA.map((criterion) => ({ criterion, value: values[criterion] })));
  assert.equal(result.score, 58); // 57.5 -> 58
  assert.equal(result.band, "medium");
  assert.equal(result.items.find((i) => i.criterion === "differentiation")?.points, 7.5);
});

test("bant sınırları: 0-49 zayıf, 50-69 orta, 70-100 iyi", () => {
  assert.equal(scoreBand(0), "weak");
  assert.equal(scoreBand(49), "weak");
  assert.equal(scoreBand(50), "medium");
  assert.equal(scoreBand(69), "medium");
  assert.equal(scoreBand(70), "good");
  assert.equal(scoreBand(100), "good");
});

test("eksik, tekrarlanan ya da geçersiz kriter puanı hata verir", () => {
  assert.throws(() => computeScore(all(3).slice(0, 5)), /Eksik kriter/);
  assert.throws(() => computeScore([...all(3), { criterion: "market", value: 3 }]), /Tekrarlanan/);
  assert.throws(() => computeScore(all(3).map((s, i) => (i === 0 ? { ...s, value: 2.5 } : s))), /Geçersiz/);
  assert.throws(() => computeScore(all(3).map((s, i) => (i === 0 ? { ...s, value: 6 } : s))), /Geçersiz/);
});
