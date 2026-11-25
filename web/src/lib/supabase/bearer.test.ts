import { test } from "node:test";
import assert from "node:assert/strict";
import { bearerToken } from "./bearer.ts";

// Örnek token değerleri SAHTEDİR.
test("bearer token: sadece 'Bearer <token>' biçimi kabul edilir", () => {
  assert.equal(bearerToken("Bearer abc.def.ghi"), "abc.def.ghi");
  assert.equal(bearerToken("bearer abc"), "abc");
  assert.equal(bearerToken(null), null);
  assert.equal(bearerToken(""), null);
  assert.equal(bearerToken("Basic abc"), null);
  assert.equal(bearerToken("Bearer"), null);
  assert.equal(bearerToken("Bearer a b"), null);
});
