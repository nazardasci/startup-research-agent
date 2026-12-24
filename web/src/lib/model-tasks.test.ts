import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { MODEL_TASKS } from "@sra/agents";

// Web'deki model çağrıları doğru adımı (MODEL_TASKS) istiyor mu? Sunucu dosyaları
// "server-only" içerdiği için çalıştırılmadan kaynak metninden kontrol edilir.
// Belge özeti, toplu ön eleme ve çeviri Claude'da FAST (Haiku) kullanmalı;
// MAIN sadece ana ajan (ön rapor, detaylı rapor) için.

const src = (...parts: string[]) => readFileSync(join(import.meta.dirname, "..", ...parts), "utf8");

test("web: belge özeti, toplu özet/ön eleme ve çeviri FAST adımlarını kullanır; getModel('main') yok", () => {
  const documentRoute = src("app", "api", "ideas", "document", "route.ts");
  assert.match(documentRoute, /getTaskModel\(\s*"document_summary"/);
  const batchRoute = src("app", "api", "batches", "[id]", "documents", "route.ts");
  assert.match(batchRoute, /batchModel\("document_summary", "batch-summarize"/);
  assert.match(batchRoute, /batchModel\("prescreen", "batch-prescreen"/);
  assert.match(src("lib", "batches", "server.ts"), /getTaskModel\(\s*task,/);
  assert.match(src("lib", "reports", "translation.ts"), /getTaskModel\(\s*"translation"/);
  for (const file of [documentRoute, batchRoute, src("lib", "batches", "server.ts"), src("lib", "reports", "translation.ts")]) {
    assert.doesNotMatch(file, /getModel\(\s*"main"/);
  }
  for (const task of ["document_summary", "prescreen", "translation", "plausibility"] as const) {
    assert.equal(MODEL_TASKS[task].claude, "fast", task);
  }
});

test("web: Claude izni oturum kullanıcısına ve kurumuna göre (modelEnvForUser); process.env doğrudan modele verilmez", () => {
  const files = {
    document: src("app", "api", "ideas", "document", "route.ts"),
    batchServer: src("lib", "batches", "server.ts"),
    batchRoute: src("app", "api", "batches", "[id]", "documents", "route.ts"),
    translation: src("lib", "reports", "translation.ts"),
    translateRoute: src("app", "api", "reports", "[id]", "translate", "route.ts"),
    pdf: src("lib", "reports", "pdf-file.ts"),
    defineAction: src("lib", "ideas", "define-action.ts"),
    defineRoute: src("app", "api", "ideas", "define", "route.ts"),
    decision: src("app", "api", "ideas", "[id]", "decision", "route.ts"),
  };
  assert.match(files.document, /await modelEnvForUser\(userId, "document"\)/);
  assert.match(files.batchServer, /await modelEnvForUser\(options\.userId, label\)/);
  assert.equal(files.batchRoute.match(/userId: auth\.userId \}\)/g)?.length, 2);
  assert.match(files.translation, /await modelEnvForUser\(options\.userId, "translate"\)/);
  assert.match(files.translateRoute, /ensureTranslation\(id, body\.data\.locale, \{ client: supabase, userId \}\)/);
  // Paylaşım linki (asAdmin): oturum yok -> legacy
  assert.match(files.pdf, /userId: options\.asAdmin \? null : ownerId/);
  for (const name of ["defineAction", "defineRoute", "decision"] as const) {
    assert.match(files[name], /getTaskModel\("define", await modelEnvForUser\(/, name);
    // Her runDefineStep çağrısı modeli açıkça alır
    assert.equal(
      files[name].match(/runDefineStep\(/g)?.length,
      files[name].match(/getTaskModel\("define", await modelEnvForUser\(/g)?.length,
      name,
    );
  }
  for (const [name, file] of Object.entries(files)) {
    assert.doesNotMatch(file, /getTaskModel\(\s*"[a-z_]+",\s*process\.env/, name);
    assert.doesNotMatch(file, /getTaskModel\(\s*task,\s*process\.env/, name);
  }
  // Yardımcı: id'nin sadece ilk 8 karakteri loglanır
  const helper = src("lib", "server", "llm.ts");
  assert.match(helper, /^import "server-only";/);
  assert.match(helper, /user: shortUserId\(userId\)/);
});
