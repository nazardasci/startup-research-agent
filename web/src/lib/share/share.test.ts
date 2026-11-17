import { test } from "node:test";
import assert from "node:assert/strict";
import { generateShareToken, hashShareToken, isShareToken, shareExpiry } from "./token.ts";
import { clientIp, createRateLimiter } from "./rate-limit.ts";

test("token: 32 bayt, URL-safe, her seferinde farklı; özet sha256 hex", () => {
  const a = generateShareToken();
  const b = generateShareToken();
  assert.notEqual(a, b);
  assert.equal(Buffer.from(a, "base64url").length, 32);
  assert.ok(isShareToken(a));
  assert.match(a, /^[A-Za-z0-9_-]+$/);
  assert.match(hashShareToken(a), /^[0-9a-f]{64}$/);
  assert.equal(hashShareToken(a), hashShareToken(a));
  assert.notEqual(hashShareToken(a), hashShareToken(b));
});

test("token biçimi: kısa, uzun ya da geçersiz karakterli değer reddedilir", () => {
  assert.equal(isShareToken(""), false);
  assert.equal(isShareToken("a".repeat(42)), false);
  assert.equal(isShareToken("a".repeat(44)), false);
  assert.equal(isShareToken(`${"a".repeat(42)}=`), false);
  assert.equal(isShareToken(`${"a".repeat(42)}/`), false);
});

test("bitiş: gün sayısı kadar sonra", () => {
  const now = new Date("2026-11-17T10:00:00.000Z");
  assert.equal(shareExpiry(7, now).toISOString(), "2026-11-24T10:00:00.000Z");
});

test("hız sınırı: pencerede sınır kadar istek, pencere bitince sıfırlanır", () => {
  const allow = createRateLimiter(3, 1000);
  assert.deepEqual([allow("ip", 0), allow("ip", 1), allow("ip", 2), allow("ip", 3)], [true, true, true, false]);
  assert.equal(allow("baska-ip", 3), true);
  assert.equal(allow("ip", 1000), true);
});

test("IP: x-forwarded-for'un ilk değeri, yoksa x-real-ip", () => {
  assert.equal(clientIp(new Headers({ "x-forwarded-for": "203.0.113.5, 10.0.0.1" })), "203.0.113.5");
  assert.equal(clientIp(new Headers({ "x-real-ip": "203.0.113.9" })), "203.0.113.9");
  assert.equal(clientIp(new Headers()), "unknown");
});
