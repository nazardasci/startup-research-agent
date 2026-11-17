import { test } from "node:test";
import assert from "node:assert/strict";
import { getRouteAccess, splitLocale } from "./routes.ts";

const locales = ["tr", "en"] as const;

test("splitLocale dili ve yolu ayırır", () => {
  assert.deepEqual(splitLocale("/tr/ideas", locales, "tr"), { locale: "tr", path: "/ideas" });
  assert.deepEqual(splitLocale("/en", locales, "tr"), { locale: "en", path: "/" });
  assert.deepEqual(splitLocale("/en/", locales, "tr"), { locale: "en", path: "/" });
  assert.deepEqual(splitLocale("/tr/ideas/", locales, "tr"), { locale: "tr", path: "/ideas" });
  assert.deepEqual(splitLocale("/tr/ideas/abc", locales, "tr"), {
    locale: "tr",
    path: "/ideas/abc",
  });
});

test("splitLocale tanınmayan dilde varsayılanı kullanır", () => {
  assert.deepEqual(splitLocale("/de/ideas", locales, "tr"), { locale: "tr", path: "/de/ideas" });
});

test("açık sayfalar", () => {
  assert.equal(getRouteAccess("/"), "public");
  assert.equal(getRouteAccess("/auth/confirm"), "public");
  assert.equal(getRouteAccess("/auth/error"), "public");
  assert.equal(getRouteAccess("/share/abc"), "public");
});

test("sadece misafir sayfaları", () => {
  assert.equal(getRouteAccess("/login"), "guest-only");
  assert.equal(getRouteAccess("/signup"), "guest-only");
});

test("diğer her şey korumalı", () => {
  for (const path of ["/ideas", "/ideas/new", "/ideas/123", "/reports/123", "/bilinmeyen"]) {
    assert.equal(getRouteAccess(path), "protected", path);
  }
  // "/auth" öneki tam eşleşmeli
  assert.equal(getRouteAccess("/authx"), "protected");
  assert.equal(getRouteAccess("/loginx"), "protected");
  assert.equal(getRouteAccess("/share"), "protected");
  assert.equal(getRouteAccess("/sharex/abc"), "protected");
});
