import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { NAV_ITEMS } from "../lib/nav.ts";

// Çeviri anahtarı testleri:
// 1. tr.json ve en.json'da tam olarak aynı anahtarlar olmalı.
// 2. Koddaki her t("...") çağrısının anahtarı iki dilde de olmalı.
// 3. Sunucunun döndürdüğü hata anahtarları (Auth.errors.*) iki dilde de olmalı.

type Messages = { [key: string]: string | Messages };

const webDir = join(import.meta.dirname, "..", "..");
const srcDir = join(webDir, "src");
const locales = ["tr", "en"] as const;

const messages = Object.fromEntries(
  locales.map((locale) => [
    locale,
    JSON.parse(readFileSync(join(webDir, "messages", `${locale}.json`), "utf8")) as Messages,
  ]),
) as Record<(typeof locales)[number], Messages>;

/** { a: { b: "x" } } -> ["a.b"] (sadece metin olan yapraklar) */
function leafKeys(obj: Messages, prefix = ""): string[] {
  return Object.entries(obj).flatMap(([key, value]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    return typeof value === "string" ? [path] : leafKeys(value, path);
  });
}

function lookup(obj: Messages, path: string): string | Messages | undefined {
  return path.split(".").reduce<string | Messages | undefined>(
    (node, part) => (node && typeof node === "object" ? node[part] : undefined),
    obj,
  );
}

function sourceFiles(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const full = join(dir, name);
    if (statSync(full).isDirectory()) return sourceFiles(full);
    return /\.(ts|tsx)$/.test(name) && !name.endsWith(".test.ts") ? [full] : [];
  });
}

type KeyUse = { file: string; key: string; kind: "exact" | "prefix" };

/**
 * Kaynak dosyalarda şu kalıpları bulur:
 *   const t = useTranslations("Ns")  /  const t = await getTranslations("Ns")
 *   t("key")       -> "Ns.key" metin olmalı
 *   t(`key.${x}`)  -> "Ns.key" bir grup olmalı (dinamik kısım ayrıca kontrol edilir)
 */
function collectKeyUses(): KeyUse[] {
  const uses: KeyUse[] = [];
  const declRe =
    /const\s+(\w+)\s*=\s*(?:await\s+)?(?:useTranslations|getTranslations)\(\s*(?:"([^"]*)")?\s*\)/g;

  for (const full of sourceFiles(srcDir)) {
    const code = readFileSync(full, "utf8");
    const file = relative(webDir, full);

    for (const [, variable, namespace = ""] of code.matchAll(declRe)) {
      const ns = namespace ? `${namespace}.` : "";
      const exactRe = new RegExp(`\\b${variable}\\(\\s*"([^"]+)"`, "g");
      const templateRe = new RegExp(`\\b${variable}\\(\\s*\`([^\`$]*)\\$\\{`, "g");

      for (const [, key] of code.matchAll(exactRe)) {
        uses.push({ file, key: ns + key, kind: "exact" });
      }
      for (const [, prefix] of code.matchAll(templateRe)) {
        uses.push({ file, key: ns + prefix.replace(/\.$/, ""), kind: "prefix" });
      }
    }
  }
  return uses;
}

test("tr.json ve en.json aynı anahtarlara sahip", () => {
  const tr = leafKeys(messages.tr).sort();
  const en = leafKeys(messages.en).sort();
  assert.deepEqual(
    tr.filter((k) => !en.includes(k)),
    [],
    "en.json'da eksik anahtarlar",
  );
  assert.deepEqual(
    en.filter((k) => !tr.includes(k)),
    [],
    "tr.json'da eksik anahtarlar",
  );
});

test("koddaki her çeviri anahtarı iki dilde de var", () => {
  const uses = collectKeyUses();
  // Testin gerçekten bir şey bulduğundan emin ol
  assert.ok(uses.length > 20, `Çok az anahtar bulundu (${uses.length}); test kalıbı bozulmuş olabilir`);

  const missing: string[] = [];
  for (const locale of locales) {
    for (const { file, key, kind } of uses) {
      const node = lookup(messages[locale], key);
      const ok = kind === "exact" ? typeof node === "string" : typeof node === "object";
      if (!ok) missing.push(`${locale}: ${key}  (${file})`);
    }
  }
  assert.deepEqual(missing, []);
});

test("sunucunun döndürdüğü hata anahtarları iki dilde de var", () => {
  // Doğrulama ve hata eşlemesi mobil uygulamayla ortak (packages/shared/src/auth.ts)
  const auth = readFileSync(join(webDir, "..", "packages", "shared", "src", "auth.ts"), "utf8");

  const errorKeys = new Set([
    // zod: { error: "invalidEmail" }
    ...[...auth.matchAll(/error:\s*"(\w+)"/g)].map((m) => m[1]),
    // mapAuthError: return "invalidCredentials";
    ...[...auth.matchAll(/return\s+"(\w+)";/g)].map((m) => m[1]),
  ]);
  assert.ok(errorKeys.size > 5, "Hata anahtarı bulunamadı; test kalıbı bozulmuş olabilir");

  const missing: string[] = [];
  for (const locale of locales) {
    for (const key of errorKeys) {
      if (typeof lookup(messages[locale], `Auth.errors.${key}`) !== "string") {
        missing.push(`${locale}: Auth.errors.${key}`);
      }
    }
  }
  assert.deepEqual(missing, []);
});

test("sol menü öğelerinin metinleri iki dilde de var", () => {
  // NavLinks, t(key) ile dinamik çağırdığı için yukarıdaki kalıp bunları göremez
  const missing = locales.flatMap((locale) =>
    NAV_ITEMS.filter(({ key }) => typeof lookup(messages[locale], `Nav.${key}`) !== "string").map(
      ({ key }) => `${locale}: Nav.${key}`,
    ),
  );
  assert.deepEqual(missing, []);
});
