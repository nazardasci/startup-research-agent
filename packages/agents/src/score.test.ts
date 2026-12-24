import { test } from "node:test";
import assert from "node:assert/strict";
import type { Criterion } from "@sra/shared";
import { computeScore, LEGACY_SCORE_WEIGHTS, reportWeights, SCORE_CRITERIA, SCORE_WEIGHTS, scoreBand } from "./score.ts";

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

const MIXED: Record<Criterion, number> = { market: 4, competition: 2, differentiation: 3, patent_risk: 5, funding: 1, feasibility: 4 };
const mixed = SCORE_CRITERIA.map((criterion) => ({ criterion, value: MIXED[criterion] }));

test("karışık puan (sürüm 2): Σ w × (s−1)/4 × 100, yuvarlanır", () => {
  // .20×75 + .15×25 + .15×50 + .15×100 + .10×0 + .25×75 = 15 + 3.75 + 7.5 + 15 + 0 + 18.75 = 60
  const result = computeScore(mixed);
  assert.equal(result.score, 60);
  assert.equal(result.band, "medium");
  assert.equal(result.items.find((i) => i.criterion === "differentiation")?.points, 7.5);
  assert.deepEqual(result.weights, SCORE_WEIGHTS);
});

test("sürüm 2 ağırlıkları; sürüm 1 (eski) ağırlıklar değişmedi ve toplamı 1", () => {
  assert.deepEqual(SCORE_WEIGHTS, { market: 0.2, competition: 0.15, differentiation: 0.15, patent_risk: 0.15, funding: 0.1, feasibility: 0.25 });
  assert.deepEqual(LEGACY_SCORE_WEIGHTS, { market: 0.2, competition: 0.2, differentiation: 0.15, patent_risk: 0.15, funding: 0.1, feasibility: 0.2 });
  assert.ok(Math.abs(Object.values(LEGACY_SCORE_WEIGHTS).reduce((a, b) => a + b, 0) - 1) < 1e-12);
});

test("eski (sürümsüz) rapor kendi ağırlıklarıyla gösterilir: aynı puan 58 kalır, yenisi kayıtlı ağırlıkla", () => {
  const oldReport: { scoring?: undefined } = {}; // scoring alanı olmayan eski rapor
  assert.deepEqual(reportWeights(oldReport), LEGACY_SCORE_WEIGHTS);
  assert.equal(computeScore(mixed, reportWeights(oldReport)).score, 58); // .20×75+.20×25+.15×50+.15×100+0+.20×75 = 57.5
  assert.equal(computeScore(mixed, reportWeights(oldReport)).items.find((i) => i.criterion === "competition")?.weight, 0.2);
  // Kayıtlı ağırlık neyse o (sabitten değil)
  const custom = { ...SCORE_WEIGHTS, competition: 0.3, feasibility: 0.1 };
  assert.deepEqual(reportWeights({ scoring: { version: 2, weights: custom } }), custom);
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
