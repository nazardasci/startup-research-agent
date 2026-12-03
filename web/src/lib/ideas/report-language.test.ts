import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ReportLanguageSchema, REPORT_LANGUAGES } from "@sra/shared";
import { routing } from "../../i18n/routing.ts";
import { JobLocaleSchema, jobReportLanguage } from "./report-language.ts";

// Rapor dili 4 dil (tr/en/es/ru), web arayüzü 2 dil (tr/en). es/ru sadece mobilde.

test("web arayüzünün dil listesi değişmedi: sadece tr ve en, varsayılan tr", () => {
  assert.deepEqual([...routing.locales], ["tr", "en"]);
  assert.equal(routing.defaultLocale, "tr");
});

test("rapor dilleri: tr, en, es, ru (zod şeması)", () => {
  assert.deepEqual([...REPORT_LANGUAGES], ["tr", "en", "es", "ru"]);
  for (const lang of ["es", "ru"]) assert.equal(ReportLanguageSchema.parse(lang), lang);
  assert.equal(ReportLanguageSchema.safeParse("de").success, false);
});

test("es/ru iş açma: istekteki dil profil varsayılanından önce gelir", () => {
  assert.equal(jobReportLanguage(JobLocaleSchema.parse("es"), "tr"), "es");
  assert.equal(jobReportLanguage(JobLocaleSchema.parse("ru"), "en"), "ru");
  // Dil gönderilmezse (web, mobil tr/en) profildeki varsayılan
  assert.equal(jobReportLanguage(JobLocaleSchema.parse(undefined), "en"), "en");
  assert.equal(jobReportLanguage(undefined, "tr"), "tr");
  assert.equal(jobReportLanguage(undefined, null), "tr");
  assert.equal(JobLocaleSchema.safeParse("fr").success, false);
});

test("migration: jobs.report_language kısıtı es ve ru'yu kabul eder", () => {
  const dir = join(import.meta.dirname, "..", "..", "..", "..", "supabase", "migrations");
  const file = readdirSync(dir).find((name) => name.endsWith("_job_report_language_es_ru.sql"));
  assert.ok(file, "migration dosyası yok");
  const sql = readFileSync(join(dir, file), "utf8");
  assert.match(sql, /report_language in \('tr', 'en', 'es', 'ru'\)/);
});
