import { test } from "node:test";
import assert from "node:assert/strict";
import { quotaFailure } from "./define-quota.ts";

test("tanım adımı: günlük limit doluysa model çağrılmadan dailyLimit (limit sayısıyla)", () => {
  assert.equal(quotaFailure({ ok: true, reportLanguage: "tr" }), null);
  assert.deepEqual(quotaFailure({ ok: false, error: "dailyLimit", limit: 3 }), { status: "error", error: "dailyLimit", limit: 3 });
  // Limit okunamadıysa (veritabanı hatası) model yine çağrılmaz
  assert.deepEqual(quotaFailure({ ok: false, error: "createFailed" }), { status: "error", error: "defineFailed" });
});
