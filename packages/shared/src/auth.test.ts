import { test } from "node:test";
import assert from "node:assert/strict";
import { mapAuthError, mapSignUpError } from "./auth.ts";

// Kayıt hataları: kayıt kapalıyken (davetsiz) veritabanı kaydı reddeder (docs/orgs.md).

test("kayıt kapalı: trigger reddi ve signup_disabled -> signupClosed; diğerleri aynı", () => {
  assert.equal(mapSignUpError({ code: "unexpected_failure", message: "Database error saving new user" }), "signupClosed");
  assert.equal(mapSignUpError({ code: "signup_disabled", message: "Signups not allowed for this instance" }), "signupClosed");
  assert.equal(mapSignUpError({ code: "email_exists", message: "User already registered" }), "userExists");
  assert.equal(mapSignUpError({ code: "weak_password" }), "weakPassword");
  assert.equal(mapSignUpError(null), "unknown");
  assert.equal(mapAuthError("signup_disabled"), "signupClosed");
});
