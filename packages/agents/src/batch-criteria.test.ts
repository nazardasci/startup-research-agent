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
import { computeScore, SCORE_CRITERIA } from "./score.ts";

// Kriter seti ve toplam puan (saf fonksiyonlar). Kriter adları ve puanlar ÖRNEK VERİDİR.

const values = (set: BatchCriteriaSet, v: number[]) => set.map((c, i) => ({ key: c.key, value: v[i] }));

// ---------- Toplam puan ----------

test("puan: Σ(puan × önem) / Σ(5 × önem) × 100, yuvarlanır; önemler sonucu değiştirir", () => {
  const set: BatchCriteriaSet = [
    { key: "market", importance: 5 },
    { key: "competition", importance: 1 },
  ];
  // (5×5 + 1×1) / (5×6) × 100 = 86,7 -> 87
  assert.equal(computeBatchScore(set, values(set, [5, 1])).score, 87);
  // Önemler yer değiştirince: (1×5 + 5×1) / 30 × 100 = 33,3 -> 33
  assert.equal(computeBatchScore(set, values(set, [1, 5])).score, 33);
  const equal: BatchCriteriaSet = set.map((c) => ({ ...c, importance: 3 }));
  // Eşit önem: (5 + 1) / 10 × 100 = 60
  const result = computeBatchScore(equal, values(equal, [5, 1]));
  assert.equal(result.score, 60);
  assert.equal(result.band, "medium");
  assert.equal(result.formula, "importance_weighted");
  // Kriter katkılarının toplamı (yuvarlanmamış) toplamı verir
  assert.equal(Math.round(result.items.reduce((s, i) => s + i.points, 0)), 60);
});

test("puan: bantlar mevcut eşiklerle (70+ iyi, 50-69 orta, altı zayıf)", () => {
  const set: BatchCriteriaSet = [{ key: "market", importance: 2 }];
  assert.equal(computeBatchScore(set, [{ key: "market", value: 4 }]).band, "good"); // 80
  assert.equal(computeBatchScore(set, [{ key: "market", value: 3 }]).band, "medium"); // 60
  assert.equal(computeBatchScore(set, [{ key: "market", value: 2 }]).band, "weak"); // 40
});

test("puan: tek kriter (önem ne olursa olsun puan × 20)", () => {
  for (const importance of [1, 3, 5]) {
    const set: BatchCriteriaSet = [{ key: "custom_1", name: "Örnek kriter", description: "Örnek açıklama", importance }];
    assert.deepEqual(
      [1, 2, 3, 4, 5].map((value) => computeBatchScore(set, [{ key: "custom_1", value }]).score),
      [20, 40, 60, 80, 100],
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
  // Önemler: 1,2,3,4,5,1 | 5,4,3,2 -> Σönem = 30, Σ(puan × önem) = 5+8+9+8+5+5 + 20+12+6+2 = 80
  // 80 / 150 × 100 = 53,3 -> 53
  assert.equal(result.score, 53);
  assert.equal(result.items.length, 10);
  assert.equal(computeBatchScore(set, values(set, Array(10).fill(5))).score, 100);
  assert.equal(computeBatchScore(set, values(set, Array(10).fill(1))).score, 20);
});

test("puan: eksik bilgi kuralı: hazır kriter sabit tablosu, özel kriter sabit 2; belirtilmişse model puanı 1-5", () => {
  for (const key of SCORE_CRITERIA) assert.equal(resolveCriterionValue(key, false, 5), NOT_STATED_VALUE[key]);
  assert.equal(resolveCriterionValue("custom_3", false, 5), CUSTOM_NOT_STATED_VALUE);
  assert.equal(CUSTOM_NOT_STATED_VALUE, 2);
  assert.equal(resolveCriterionValue("custom_1", true, 4.4), 4);
  assert.equal(resolveCriterionValue("market", true, 9), 5);

  // Belgede hiçbir şey yoksa: varsayılan sette (hepsi Orta) sabit puanlar
  const result = computeBatchScore(
    DEFAULT_CRITERIA_SET,
    DEFAULT_CRITERIA_SET.map((c) => ({ key: c.key, value: resolveCriterionValue(c.key, false, 5) })),
  );
  // (2+3+2+3+3+2) / 30 × 100 = 50
  assert.equal(result.score, 50);
});

test("puan: eski grup (set null) mevcut ağırlıklı formülü kullanır; eski puanlar değişmez", () => {
  const legacy = [4, 3, 4, 5, 2, 3];
  const input = SCORE_CRITERIA.map((key, i) => ({ key, value: legacy[i] }));
  const result = computeBatchScore(null, input);
  const old = computeScore(SCORE_CRITERIA.map((criterion, i) => ({ criterion, value: legacy[i] })));
  assert.equal(result.score, old.score);
  assert.equal(result.score, 64);
  assert.equal(result.band, old.band);
  assert.equal(result.formula, "legacy_weights");
  assert.ok(result.items.every((i) => i.importance === null));
  assert.deepEqual(criteriaKeys(null), SCORE_CRITERIA);
  // Eski gruplarda özel kriter olamaz
  assert.throws(() => computeBatchScore(null, [...input, { key: "custom_1", value: 3 }]));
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
