import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { localeOrDefault, parseLocale } from "../lib/i18n/action-locale.ts";

// Server Action'lar ve route handler'lar locale'i root params üzerinden
// okuyamaz. Next.js çalışma anında şu hatayı verir:
//   "import('next/root-params').locale() was used inside a Server Action.
//    This is not supported."
// next-intl'in getLocale(), parametresiz getTranslations("Ns") vb. çağrıları
// i18n/request.ts üzerinden root params'a gider. Bu test, böyle çağrıların
// "use server" dosyalarına ve app/**/route.ts'e girmesini engeller.
// Doğrusu: locale'i istemciden parametre olarak al, parseLocale ile doğrula,
// gerekirse getTranslations({ locale, namespace }) kullan.

const srcDir = join(import.meta.dirname, "..");

const FORBIDDEN: { pattern: RegExp; why: string }[] = [
  { pattern: /from\s+["']next\/root-params["']/, why: "next/root-params import" },
  { pattern: /\bgetLocale\s*\(/, why: "getLocale()" },
  { pattern: /\brequestLocale\b/, why: "requestLocale" },
  {
    // Locale'i açıkça almayan next-intl sunucu çağrıları: getTranslations() / getTranslations("Ns")
    pattern: /\bget(?:Translations|Messages|Formatter|Now|TimeZone)\s*\(\s*(?:\)|["'`])/,
    why: "locale'siz next-intl sunucu çağrısı (getTranslations({ locale, namespace }) kullanın)",
  },
  { pattern: /\brequireUser\s*\(/, why: "requireUser() (içinde getLocale çağırır)" },
];

/** Bir kaynak koddaki yasak kullanımları döndürür. */
function violations(code: string): string[] {
  return FORBIDDEN.filter(({ pattern }) => pattern.test(code)).map(({ why }) => why);
}

function allFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return allFiles(full);
    return /\.(ts|tsx)$/.test(name) && !name.endsWith(".test.ts") ? [full] : [];
  });
}

/** Dosya başındaki "use server" yönergesi (yorumlar ve boş satırlar atlanır). */
function isServerActionFile(code: string): boolean {
  const firstStatement = code.replace(/^(\s|\/\/[^\n]*\n|\/\*[\s\S]*?\*\/)*/, "");
  return /^["']use server["']/.test(firstStatement);
}

const files = allFiles(srcDir);
const actionFiles = files.filter((file) => isServerActionFile(readFileSync(file, "utf8")));
const routeFiles = files.filter((file) => /[\\/]app[\\/].*[\\/]route\.ts$/.test(file));
const checked = [...actionFiles, ...routeFiles].map((file) => relative(srcDir, file).replaceAll("\\", "/"));

test("denetim kuralı kötü örneği yakalar, iyi örneği geçirir", () => {
  assert.deepEqual(violations('const locale = await getLocale();'), ["getLocale()"]);
  assert.ok(violations('const t = await getTranslations("IdeaFlow");').length > 0);
  assert.ok(violations("import { locale } from 'next/root-params';").length > 0);
  assert.deepEqual(violations('const t = await getTranslations({ locale, namespace: "IdeaFlow" });'), []);
  assert.equal(isServerActionFile('// yorum\n"use server";\nexport async function a() {}'), true);
  assert.equal(isServerActionFile('import x from "y";\n"use server";'), false);
});

test("bilinen Server Action ve route dosyaları denetleniyor (test boşa çalışmıyor)", () => {
  for (const expected of ["lib/ideas/define-action.ts", "lib/auth/actions.ts", "app/api/ideas/route.ts"]) {
    assert.ok(checked.includes(expected), `${expected} denetim listesinde yok: ${checked.join(", ")}`);
  }
});

test("Server Action ve route handler'lar locale'i root params'tan okumaz", () => {
  const problems = [...actionFiles, ...routeFiles].flatMap((file) => {
    const found = violations(readFileSync(file, "utf8"));
    return found.map((why) => `${relative(srcDir, file)}: ${why}`);
  });
  assert.deepEqual(problems, []);
});

test("parseLocale sadece routing.locales'teki dilleri kabul eder", () => {
  assert.equal(parseLocale("tr"), "tr");
  assert.equal(parseLocale("en"), "en");
  assert.equal(parseLocale("de"), null);
  assert.equal(parseLocale(""), null);
  assert.equal(parseLocale(undefined), null);
  assert.equal(parseLocale(null), null);
  assert.equal(localeOrDefault("xx"), "tr");
  assert.equal(localeOrDefault("en"), "en");
});
