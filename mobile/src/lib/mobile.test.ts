/// <reference types="node" />
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { summarize, type ReportRow } from "./report-content.ts";
import { LOCALES, localeFromLanguage, lookup, pluralCategory, translate, type Locale, type Messages } from "./translate.ts";

// Mobil çeviri ve rapor yardımcılarının testleri. Örnek veriler SAHTEDİR.

const mobileDir = join(import.meta.dirname, "..", "..");
const read = (path: string) => JSON.parse(readFileSync(path, "utf8")) as Messages;
// es/ru: İngilizce yedek OLMADAN birleştirilir; koddaki her anahtar bu dillerde de yazılmış olmalı
const messages = Object.fromEntries(
  LOCALES.map((locale) => [
    locale,
    { ...read(join(mobileDir, "..", "web", "messages", `${locale}.json`)), ...read(join(mobileDir, "messages", `${locale}.json`)) },
  ]),
) as Record<Locale, Messages>;

function leafKeys(obj: Messages, prefix = ""): string[] {
  return Object.entries(obj).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof value === "string" ? [path] : leafKeys(value, path);
  });
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx)$/.test(name) && !name.endsWith(".test.ts") ? [full] : [];
  });
}

test("mobile/messages: 4 dil (tr, en, es, ru) aynı anahtarlara sahip", () => {
  const en = leafKeys(read(join(mobileDir, "messages", "en.json"))).sort();
  for (const locale of LOCALES) {
    assert.deepEqual(leafKeys(read(join(mobileDir, "messages", `${locale}.json`))).sort(), en, locale);
  }
});

test("web/messages es ve ru: içerdikleri her alanda İngilizceyle aynı anahtarlar, boş metin yok", () => {
  const en = read(join(mobileDir, "..", "web", "messages", "en.json"));
  for (const locale of ["es", "ru"] as const) {
    const file = read(join(mobileDir, "..", "web", "messages", `${locale}.json`));
    for (const [namespace, value] of Object.entries(file)) {
      const expected = leafKeys(en[namespace] as Messages, namespace).sort();
      assert.deepEqual(leafKeys(value as Messages, namespace).sort(), expected, `${locale}: ${namespace}`);
      for (const key of expected) assert.ok(String(lookup(file, key)).trim(), `${locale}: ${key} boş`);
    }
  }
});

test("koddaki her t(...) anahtarı iki dilde de var", () => {
  const uses: { file: string; key: string; group: boolean }[] = [];
  for (const full of sourceFiles(join(mobileDir, "src"))) {
    const code = readFileSync(full, "utf8");
    const file = relative(mobileDir, full);
    for (const [, key] of code.matchAll(/\bt\(\s*"([^"]+)"/g)) uses.push({ file, key, group: false });
    // t(`Score.bands.${band}`) -> "Score.bands" bir grup olmalı
    for (const [, prefix] of code.matchAll(/\bt\(\s*`([^`$]*)\$\{/g)) uses.push({ file, key: prefix.replace(/\.$/, ""), group: true });
    // t(hidden ? "a" : "b")
    for (const [, a, b] of code.matchAll(/\bt\(\s*\w+\s*\?\s*"([^"]+)"\s*:\s*"([^"]+)"/g)) {
      uses.push({ file, key: a, group: false }, { file, key: b, group: false });
    }
  }
  assert.ok(uses.length > 30, `Çok az anahtar bulundu (${uses.length}); test kalıbı bozulmuş olabilir`);
  const missing = LOCALES.flatMap((locale) =>
    uses
      .filter(({ key, group }) => {
        const node = lookup(messages[locale], key);
        return group ? typeof node !== "object" : typeof node !== "string";
      })
      .map(({ file, key }) => `${locale}: ${key} (${file})`),
  );
  assert.deepEqual(missing, []);
});

test("çeviri: yer tutucular doldurulur, eksik anahtar kendisi döner", () => {
  assert.equal(translate(messages.tr, "Score.aria", { score: 68, max: 100, band: "Orta" }), "Fizibilite puanı 68/100, Orta");
  assert.equal(translate(messages.en, "Yok.boyle"), "Yok.boyle");
  assert.equal(localeFromLanguage("tr"), "tr");
  assert.equal(localeFromLanguage("de"), "en");
  assert.equal(localeFromLanguage(null), "en");
});

test("telefon dili: es ve ru desteklenir, bölge ekleri yok sayılır", () => {
  assert.equal(localeFromLanguage("es"), "es");
  assert.equal(localeFromLanguage("ES-mx"), "es");
  assert.equal(localeFromLanguage("ru"), "ru");
  assert.equal(localeFromLanguage("ru_RU"), "ru");
  assert.equal(localeFromLanguage("uk"), "en");
});

test("Rusça çoğul: one / few / many", () => {
  assert.deepEqual([1, 21, 2, 4, 22, 5, 11, 12, 14, 25, 0].map((n) => pluralCategory("ru", n)), [
    "one", "one", "few", "few", "few", "many", "many", "many", "many", "many", "many",
  ]);
  const days = (count: number) => translate(messages.ru, "ReportPage.share.days", { count }, "ru");
  assert.deepEqual([1, 3, 7, 21, 30].map(days), ["1 день", "3 дня", "7 дней", "21 день", "30 дней"]);
  assert.equal(translate(messages.es, "ReportPage.share.days", { count: 1 }, "es"), "1 día");
  assert.equal(translate(messages.es, "ReportPage.share.days", { count: 7 }, "es"), "7 días");
  assert.equal(translate(messages.tr, "SettingsPage.shares.views", { count: 0 }, "tr"), translate(messages.tr, "SettingsPage.shares.views", { count: 0 }));
});

const row = (patch: Partial<ReportRow> = {}): ReportRow => ({
  id: "r1",
  kind: "preliminary",
  score: "68.25",
  created_at: "2026-11-20T10:00:00Z",
  translations: null,
  idea_versions: { idea_id: "i1", ideas: { title: "Örnek fikir" } },
  content: { language: "tr", summary: "Örnek özet." },
  ...patch,
});

test("rapor satırı: numeric puan sayıya çevrilir, bandı kod hesaplar", () => {
  const s = summarize(row(), "tr");
  assert.equal(s.score, 68.25);
  assert.equal(s.band, "medium");
  assert.equal(summarize(row({ score: null }), "tr").band, null);
  assert.equal(summarize(row({ idea_versions: null }), "tr").title, null);
});
