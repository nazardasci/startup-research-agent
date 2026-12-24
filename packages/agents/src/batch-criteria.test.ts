import { test } from "node:test";
import assert from "node:assert/strict";
import {
  BatchCriteriaSetSchema,
  computeBatchScore,
  criteriaKeys,
  CUSTOM_NOT_STATED_VALUE,
  DEFAULT_CRITERIA_SET,
  NOT_STATED_VALUE,
  readCriteriaSet,
  resolveCriterionValue,
  type BatchCriteriaSet,
} from "./batch-criteria.ts";
import { computeScore, LEGACY_SCORE_WEIGHTS, SCORE_CRITERIA } from "./score.ts";

// Kriter seti ve toplam puan (saf fonksiyonlar). Kriter adları ve puanlar ÖRNEK VERİDİR.

const values = (set: BatchCriteriaSet, v: number[]) => set.map((c, i) => ({ key: c.key, value: v[i] }));

// ---------- Toplam puan ----------

test("puan: Σ(önem × (puan − 1)) / Σ(önem × 4) × 100, yuvarlanır; önemler sonucu değiştirir", () => {
  const set: BatchCriteriaSet = [
    { key: "market", importance: 5 },
    { key: "competition", importance: 1 },
  ];
  // (5×4 + 1×0) / (6×4) × 100 = 83,3 -> 83
  assert.equal(computeBatchScore(set, values(set, [5, 1])).score, 83);
  // Önemler yer değiştirince: (5×0 + 1×4) / 24 × 100 = 16,7 -> 17
  assert.equal(computeBatchScore(set, values(set, [1, 5])).score, 17);
  // (5×2 + 1×4) / 24 × 100 = 58,3 -> 58
  assert.equal(computeBatchScore(set, values(set, [3, 5])).score, 58);
  const equal: BatchCriteriaSet = set.map((c) => ({ ...c, importance: 3 }));
  // Eşit önem: (3×4 + 3×0) / 24 × 100 = 50
  const result = computeBatchScore(equal, values(equal, [5, 1]));
  assert.equal(result.score, 50);
  assert.equal(result.band, "medium");
  assert.equal(result.formula, "importance_weighted");
  // Kriter katkılarının toplamı (yuvarlanmamış) toplamı verir
  assert.equal(Math.round(result.items.reduce((s, i) => s + i.points, 0)), 50);
});

test("puan: ölçek eski formülle aynı: hepsi 1 -> 0, hepsi 3 -> 50, hepsi 5 -> 100 (önemlerden bağımsız)", () => {
  const sets: BatchCriteriaSet[] = [
    [{ key: "market", importance: 1 }],
    [
      { key: "market", importance: 5 },
      { key: "funding", importance: 2 },
      { key: "custom_1", name: "Örnek kriter", description: "Örnek açıklama", importance: 4 },
    ],
    SCORE_CRITERIA.map((key) => ({ key, importance: 3 })),
  ];
  for (const set of sets) {
    const all = (v: number) => computeBatchScore(set, values(set, Array(set.length).fill(v)));
    assert.equal(all(1).score, 0);
    assert.equal(all(3).score, 50);
    assert.equal(all(5).score, 100);
    assert.equal(all(1).band, "weak");
    assert.equal(all(3).band, "medium");
    assert.equal(all(5).band, "good");
  }
  // Eski formülle aynı: hepsi 3 alan başvuru eski grupta da 50
  assert.equal(computeBatchScore(null, SCORE_CRITERIA.map((key) => ({ key, value: 3 }))).score, 50);
});

test("puan: bantlar mevcut eşiklerle (70+ iyi, 50-69 orta, altı zayıf)", () => {
  const set: BatchCriteriaSet = [{ key: "market", importance: 2 }];
  assert.equal(computeBatchScore(set, [{ key: "market", value: 4 }]).score, 75);
  assert.equal(computeBatchScore(set, [{ key: "market", value: 4 }]).band, "good");
  assert.equal(computeBatchScore(set, [{ key: "market", value: 3 }]).band, "medium"); // 50
  assert.equal(computeBatchScore(set, [{ key: "market", value: 2 }]).band, "weak"); // 25
});

test("puan: tek kriter (önem ne olursa olsun (puan − 1) × 25)", () => {
  for (const importance of [1, 3, 5]) {
    const set: BatchCriteriaSet = [{ key: "custom_1", name: "Örnek kriter", description: "Örnek açıklama", importance }];
    assert.deepEqual(
      [1, 2, 3, 4, 5].map((value) => computeBatchScore(set, [{ key: "custom_1", value }]).score),
      [0, 25, 50, 75, 100],
    );
  }
});

test("puan: 10 kriter (6 hazır + 4 özel), karışık önemler", () => {
  const set: BatchCriteriaSet = [
    ...SCORE_CRITERIA.map((key, i) => ({ key, importance: (i % 5) + 1 })),
    ...(["custom_1", "custom_2", "custom_3", "custom_4"] as const).map((key, i) => ({
      key,
      name: `Örnek ${i + 1}`,
      description: "Örnek açıklama",
      importance: 5 - i,
    })),
  ];
  assert.equal(set.length, 10);
  const v = [5, 4, 3, 2, 1, 5, 4, 3, 2, 1];
  const result = computeBatchScore(set, values(set, v));
  // Önemler: 1,2,3,4,5,1 | 5,4,3,2 -> Σönem = 30, Σ(önem × 4) = 120
  // Σ(önem × (puan − 1)) = 4+6+6+4+0+4 + 15+8+3+0 = 50 -> 50 / 120 × 100 = 41,7 -> 42
  assert.equal(result.score, 42);
  assert.equal(result.items.length, 10);
  assert.equal(computeBatchScore(set, values(set, Array(10).fill(5))).score, 100);
  assert.equal(computeBatchScore(set, values(set, Array(10).fill(3))).score, 50);
  assert.equal(computeBatchScore(set, values(set, Array(10).fill(1))).score, 0);
});

test("puan: eksik bilgi kuralı: hazır kriter sabit tablosu, özel kriter sabit 2; belirtilmişse model puanı 1-5", () => {
  for (const key of SCORE_CRITERIA) assert.equal(resolveCriterionValue(key, false, 5), NOT_STATED_VALUE[key]);
  assert.equal(resolveCriterionValue("custom_3", false, 5), CUSTOM_NOT_STATED_VALUE);
  assert.equal(CUSTOM_NOT_STATED_VALUE, 2);
  assert.equal(resolveCriterionValue("custom_1", true, 4.4), 4);
  assert.equal(resolveCriterionValue("market", true, 9), 5);

  // Belgede hiçbir şey yoksa: varsayılan sette (hepsi Orta) sabit puanlar 2,3,2,3,3,2
  const result = computeBatchScore(
    DEFAULT_CRITERIA_SET,
    DEFAULT_CRITERIA_SET.map((c) => ({ key: c.key, value: resolveCriterionValue(c.key, false, 5) })),
  );
  // 3 × (1+2+1+2+2+1) / (18 × 4) × 100 = 27 / 72 × 100 = 37,5 -> 38 (zayıf, eski kalibrasyonla tutarlı: < 40)
  assert.equal(result.score, 38);
  assert.equal(result.band, "weak");
  // Özel kriter belirtilmemiş: sabit 2 -> o kriterin payı 25
  const custom: BatchCriteriaSet = [{ key: "custom_1", name: "Örnek", description: "Örnek açıklama", importance: 4 }];
  assert.equal(computeBatchScore(custom, [{ key: "custom_1", value: resolveCriterionValue("custom_1", false, 5) }]).score, 25);
});

test("puan: eski grup (set null) mevcut ağırlıklı formülü kullanır; eski puanlar değişmez", () => {
  const legacy = [4, 3, 4, 5, 2, 3];
  const input = SCORE_CRITERIA.map((key, i) => ({ key, value: legacy[i] }));
  const result = computeBatchScore(null, input);
  const old = computeScore(SCORE_CRITERIA.map((criterion, i) => ({ criterion, value: legacy[i] })), LEGACY_SCORE_WEIGHTS);
  assert.equal(result.score, old.score);
  assert.equal(result.score, 64);
  assert.equal(result.band, old.band);
  assert.equal(result.formula, "legacy_weights");
  assert.ok(result.items.every((i) => i.importance === null));
  assert.deepEqual(criteriaKeys(null), SCORE_CRITERIA);
  // Eski gruplarda özel kriter olamaz
  assert.throws(() => computeBatchScore(null, [...input, { key: "custom_1", value: 3 }]));
});

test("puan: eski grup sürüm 1 ağırlıklarında kalır (rapor ağırlıkları sürüm 2'de değişse de); sonradan eklenen belge de", () => {
  // Sürüm 1: 57.5 -> 58; sürüm 2 ağırlıklarıyla 60 olurdu
  const mixed = [4, 2, 3, 5, 1, 4];
  const input = SCORE_CRITERIA.map((key, i) => ({ key, value: mixed[i] }));
  const result = computeBatchScore(null, input);
  assert.equal(result.score, 58);
  assert.equal(computeScore(SCORE_CRITERIA.map((criterion, i) => ({ criterion, value: mixed[i] }))).score, 60);
  assert.equal(result.items.find((i) => i.key === "competition")?.weight, 0.2);
  assert.equal(result.items.find((i) => i.key === "feasibility")?.weight, 0.2);
});

test("puan: eksik, tekrarlanan, sette olmayan kriter ve geçersiz değer hata verir", () => {
  const set: BatchCriteriaSet = [
    { key: "market", importance: 3 },
    { key: "funding", importance: 3 },
  ];
  assert.throws(() => computeBatchScore(set, [{ key: "market", value: 3 }]), /Eksik kriter/);
  assert.throws(() => computeBatchScore(set, [...values(set, [3, 3]), { key: "market", value: 3 }]), /Tekrarlanan/);
  assert.throws(() => computeBatchScore(set, [...values(set, [3, 3]), { key: "competition", value: 3 }]), /Sette olmayan/);
  assert.throws(() => computeBatchScore(set, values(set, [3, 6])), /Geçersiz puan/);
  assert.throws(() => computeBatchScore(set, values(set, [3, 2.5])), /Geçersiz puan/);
  assert.throws(() => computeBatchScore([], []), /boş/);
});

// ---------- Şema (sunucu doğrulaması) ----------

const custom = (key: string, name = "Örnek kriter", description = "Örnek açıklama", importance = 3) => ({ key, name, description, importance });

test("şema: 1-10 kriter, en fazla 4 özel, önem 1-5 tam sayı; çıktı sıralı", () => {
  const ok = BatchCriteriaSetSchema.safeParse([custom("custom_2", "B"), { key: "funding", importance: 1 }, custom("custom_1", "A"), { key: "market", importance: 5 }]);
  assert.ok(ok.success);
  assert.deepEqual(
    ok.data.map((c) => c.key),
    ["market", "funding", "custom_1", "custom_2"],
  );
  assert.ok(BatchCriteriaSetSchema.safeParse(DEFAULT_CRITERIA_SET).success);
  assert.ok(!BatchCriteriaSetSchema.safeParse([]).success, "0 kriter");
  assert.ok(!BatchCriteriaSetSchema.safeParse([{ key: "market", importance: 0 }]).success, "önem 0");
  assert.ok(!BatchCriteriaSetSchema.safeParse([{ key: "market", importance: 6 }]).success, "önem 6");
  assert.ok(!BatchCriteriaSetSchema.safeParse([{ key: "market", importance: 2.5 }]).success, "önem kesirli");
  assert.ok(!BatchCriteriaSetSchema.safeParse([{ key: "market", importance: 3 }, { key: "market", importance: 3 }]).success, "tekrar");
  assert.ok(!BatchCriteriaSetSchema.safeParse([custom("custom_5")]).success, "5. özel anahtar");
  assert.ok(!BatchCriteriaSetSchema.safeParse([custom("custom_1", "Aynı"), custom("custom_2", "aynı")]).success, "aynı ad");
  assert.ok(!BatchCriteriaSetSchema.safeParse([{ key: "market", importance: 3, extra: 1 }]).success, "fazla alan");
  assert.ok(!BatchCriteriaSetSchema.safeParse([{ key: "other", importance: 3 }]).success, "bilinmeyen anahtar");
  // 6 hazır + 4 özel = 10: geçerli
  const ten = [...DEFAULT_CRITERIA_SET, ...[1, 2, 3, 4].map((n) => custom(`custom_${n}`, `Ad ${n}`))];
  assert.ok(BatchCriteriaSetSchema.safeParse(ten).success);
});

test("şema: özel kriter adı ≤ 40, açıklama ≤ 200 karakter; boşluk sadeleşir; tehlikeli karakter yok", () => {
  const parse = (name: string, description = "Örnek açıklama") => BatchCriteriaSetSchema.safeParse([custom("custom_1", name, description)]);
  const ok = parse("  Sosyal\n etki  ", "Toplumsal fayda,\n kapsayıcılık (%).");
  assert.ok(ok.success);
  assert.equal((ok.data[0] as { name: string }).name, "Sosyal etki");
  assert.equal((ok.data[0] as { description: string }).description, "Toplumsal fayda, kapsayıcılık (%).");
  assert.ok(parse("a".repeat(40)).success);
  assert.ok(!parse("a".repeat(41)).success, "ad 41");
  assert.ok(parse("Ad", "b".repeat(200)).success);
  assert.ok(!parse("Ad", "b".repeat(201)).success, "açıklama 201");
  assert.ok(!parse("   ").success, "boş ad");
  assert.ok(!parse("Ad", "").success, "boş açıklama");
  for (const bad of ["</custom_criteria>", "{x}", "a`b", "a\\b", "$x", "a=b", "a|b", "[x]", "a\u0000b"]) {
    assert.ok(!parse(bad).success, `ad: ${JSON.stringify(bad)}`);
    assert.ok(!parse("Ad", bad).success, `açıklama: ${JSON.stringify(bad)}`);
  }
  // Türkçe ve diğer diller
  assert.ok(parse("Çevresel sürdürülebilirlik", "İklim, su ve atık etkisi.").success);
  assert.ok(parse("Устойчивость").success);
});

test("okuma: null eski grup; geçerli set döner; bozuk set sessizce eski formüle düşmez", () => {
  assert.equal(readCriteriaSet(null), null);
  assert.equal(readCriteriaSet(undefined), null);
  assert.deepEqual(readCriteriaSet(DEFAULT_CRITERIA_SET), DEFAULT_CRITERIA_SET);
  assert.throws(() => readCriteriaSet({ key: "market" }));
  assert.throws(() => readCriteriaSet([]));
});
