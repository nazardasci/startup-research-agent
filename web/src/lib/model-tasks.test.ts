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
