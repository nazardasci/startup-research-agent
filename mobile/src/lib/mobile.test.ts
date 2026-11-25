/// <reference types="node" />
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { detail, summarize, type ReportRow } from "./report-content.ts";
import { localeFromLanguage, lookup, translate, type Messages } from "./translate.ts";

// Mobil çeviri ve rapor yardımcılarının testleri. Örnek veriler SAHTEDİR.

const mobileDir = join(import.meta.dirname, "..", "..");
const read = (path: string) => JSON.parse(readFileSync(path, "utf8")) as Messages;
const messages = Object.fromEntries(
  (["tr", "en"] as const).map((locale) => [
    locale,
    { ...read(join(mobileDir, "..", "web", "messages", `${locale}.json`)), ...read(join(mobileDir, "messages", `${locale}.json`)) },
  ]),
) as Record<"tr" | "en", Messages>;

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

test("mobile/messages: tr ve en aynı anahtarlara sahip", () => {
  const tr = leafKeys(read(join(mobileDir, "messages", "tr.json"))).sort();
  const en = leafKeys(read(join(mobileDir, "messages", "en.json"))).sort();
  assert.deepEqual(tr, en);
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
  const missing = (["tr", "en"] as const).flatMap((locale) =>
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

test("rapor detayı: önbellekteki çeviri kullanılır, yoksa orijinal ve dili", () => {
  const translations = { en: { texts: { "Örnek fikir": "Sample idea" }, content: { language: "en", summary: "Sample summary." } } };
  const en = detail(row({ translations }), "en");
  assert.equal(en.title, "Sample idea");
  assert.equal(en.summary, "Sample summary.");
  assert.equal(en.language, "en");
  const untranslated = detail(row(), "en");
  assert.equal(untranslated.summary, "Örnek özet.");
  assert.equal(untranslated.language, "tr");
});

test("detaylı rapor: özet, yönetici özeti cümlelerinden", () => {
  const content = {
    language: "tr",
    sections: [
      { id: "market", paragraphs: [[{ text: "Pazar.", source_ids: [], flag: null }]] },
      {
        id: "executive_summary",
        paragraphs: [
          [
            { text: "Birinci cümle.", source_ids: ["s1"], flag: null },
            { text: "İkinci cümle.", source_ids: [], flag: null },
          ],
          [{ text: "Yeni paragraf.", source_ids: [], flag: null }],
        ],
      },
    ],
  };
  assert.equal(detail(row({ kind: "full", content }), "tr").summary, "Birinci cümle. İkinci cümle.\n\nYeni paragraf.");
});
