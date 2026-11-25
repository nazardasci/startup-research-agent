import { test } from "node:test";
import assert from "node:assert/strict";
import { changePassword, type PasswordPort } from "./password.ts";
import { confirmsEmail, deleteAccount, ownPdfPaths, type AccountStore } from "./delete-account.ts";
import { dailyUsage, nextResetIso } from "./usage.ts";

// Hesap silme ve kullanım. Kullanıcılar, fikirler ve dosyalar ÖRNEKTİR (sahte).

const ALICE = "11111111-1111-4111-8111-111111111111";
const BOB = "22222222-2222-4222-8222-222222222222";

/**
 * Bellekte küçük bir veritabanı: tablolar ve auth.users'tan başlayan
 * "on delete cascade" zinciri, migration'lardaki ilişkilerle aynı.
 */
function fakeStore() {
  const db = {
    users: new Set([ALICE, BOB]),
    profiles: [{ id: ALICE }, { id: BOB }],
    ideas: [
      { id: "ia", user_id: ALICE },
      { id: "ib", user_id: BOB },
    ],
    idea_versions: [
      { id: "va", idea_id: "ia" },
      { id: "vb", idea_id: "ib" },
    ],
    jobs: [
      { id: "ja", idea_version_id: "va" },
      { id: "jb", idea_version_id: "vb" },
    ],
    reports: [
      { id: "ra", idea_version_id: "va" },
      { id: "rb", idea_version_id: "vb" },
    ],
    decisions: [
      { id: "da", idea_id: "ia" },
      { id: "db", idea_id: "ib" },
    ],
    report_shares: [
      { id: "sa", report_id: "ra", user_id: ALICE },
      { id: "sb", report_id: "rb", user_id: BOB },
    ],
    files: new Set([`${ALICE}/ra.tr.pdf`, `${ALICE}/ra.en.pdf`, `${BOB}/rb.tr.pdf`]),
  };
  const calls = { listed: [] as string[], removed: [] as string[][], deleted: [] as string[] };
  const store: AccountStore = {
    async listPdfPaths(userId) {
      calls.listed.push(userId);
      // Kötü durum: liste başka kullanıcının dosyasını ve hileli bir yolu da döndürüyor
      return [...db.files].filter((f) => f.startsWith(`${userId}/`)).concat(`${BOB}/rb.tr.pdf`, `${userId}/../${BOB}/rb.tr.pdf`);
    },
    async removePdfs(paths) {
      calls.removed.push(paths);
      for (const p of paths) db.files.delete(p);
    },
    async deleteUser(userId) {
      calls.deleted.push(userId);
      db.users.delete(userId);
      db.profiles = db.profiles.filter((p) => p.id !== userId);
      const ideas = new Set(db.ideas.filter((i) => i.user_id === userId).map((i) => i.id));
      db.ideas = db.ideas.filter((i) => !ideas.has(i.id));
      const versions = new Set(db.idea_versions.filter((v) => ideas.has(v.idea_id)).map((v) => v.id));
      db.idea_versions = db.idea_versions.filter((v) => !versions.has(v.id));
      db.jobs = db.jobs.filter((j) => !versions.has(j.idea_version_id));
      const reports = new Set(db.reports.filter((r) => versions.has(r.idea_version_id)).map((r) => r.id));
      db.reports = db.reports.filter((r) => !reports.has(r.id));
      db.decisions = db.decisions.filter((d) => !ideas.has(d.idea_id));
      db.report_shares = db.report_shares.filter((s) => s.user_id !== userId && !reports.has(s.report_id));
    },
  };
  return { db, calls, store };
}

test("hesap silme: kullanıcının satırları, PDF'leri ve paylaşımları gider; başka kullanıcınınkiler kalır", async () => {
  const { db, calls, store } = fakeStore();
  const result = await deleteAccount(store, ALICE);

  assert.equal(result.removedPdfs, 2);
  assert.deepEqual(calls.deleted, [ALICE]);
  assert.deepEqual(calls.listed, [ALICE]);
  // Silinen her dosya Alice'in klasöründe
  for (const path of calls.removed.flat()) assert.ok(path.startsWith(`${ALICE}/`), path);

  assert.equal(db.users.has(ALICE), false);
  for (const table of ["profiles", "ideas", "idea_versions", "jobs", "reports", "decisions", "report_shares"] as const) {
    assert.equal(db[table].length, 1, table);
    assert.ok(db[table].every((row) => !JSON.stringify(row).includes(ALICE) && !/a$/.test(row.id)), table);
  }
  // Bob'un her şeyi yerinde
  assert.equal(db.users.has(BOB), true);
  assert.deepEqual([...db.files], [`${BOB}/rb.tr.pdf`]);
  assert.deepEqual(db.report_shares, [{ id: "sb", report_id: "rb", user_id: BOB }]);
});

test("hesap silme: PDF listesi boşsa sadece kullanıcı silinir; geçersiz id ile hiçbir şey yapılmaz", async () => {
  const { calls, store } = fakeStore();
  await assert.rejects(deleteAccount(store, ""), /Geçersiz/);
  await assert.rejects(deleteAccount(store, "*"), /Geçersiz/);
  assert.equal(calls.deleted.length + calls.removed.length + calls.listed.length, 0);

  const empty: AccountStore = { ...store, listPdfPaths: async () => [] };
  assert.deepEqual(await deleteAccount(empty, BOB), { removedPdfs: 0 });
  assert.deepEqual(calls.removed, []);
  assert.deepEqual(calls.deleted, [BOB]);
});

test("hesap silme: yol süzgeci klasör dışına ve kök klasöre izin vermez", () => {
  assert.deepEqual(ownPdfPaths(ALICE, [`${ALICE}/a.pdf`, `${ALICE}/a.pdf`, `${ALICE}/`, `${ALICE}x/b.pdf`, `${ALICE}/../${BOB}/c.pdf`, `${BOB}/d.pdf`]), [
    `${ALICE}/a.pdf`,
  ]);
});

test("hesap silme onayı: kendi e-postası yazılmalı", () => {
  assert.equal(confirmsEmail(" Ornek@Example.com ", "ornek@example.com"), true);
  assert.equal(confirmsEmail("baska@example.com", "ornek@example.com"), false);
  assert.equal(confirmsEmail("", "ornek@example.com"), false);
  assert.equal(confirmsEmail("ornek@example.com", null), false);
  assert.equal(confirmsEmail(undefined, "ornek@example.com"), false);
});

test("kullanım: kalan hak ve İstanbul'da gece yarısı sıfırlanma", () => {
  // 25 Kasım 2026 14:00 İstanbul (UTC+3) -> sıfırlanma 26 Kasım 00:00 İstanbul = 25 Kasım 21:00 UTC
  const now = new Date("2026-11-25T11:00:00Z");
  assert.equal(nextResetIso(now), "2026-11-25T21:00:00.000Z");
  // Gece yarısından hemen sonra: ertesi gün
  assert.equal(nextResetIso(new Date("2026-11-25T21:00:30Z")), "2026-11-26T21:00:00.000Z");
  assert.deepEqual(dailyUsage(3, 1, now), { limit: 3, used: 1, remaining: 2, resetsAt: "2026-11-25T21:00:00.000Z" });
  assert.equal(dailyUsage(3, 5, now).remaining, 0);
  assert.equal(dailyUsage(0, 0, now).remaining, 0);
});

// ---------- Şifre değiştirme ----------


function fakePassword(current = "eski-sifre-1", owner = ALICE) {
  const calls = { signIn: 0, update: [] as string[], ended: 0 };
  const port: PasswordPort = {
    async signIn(_email, password) {
      calls.signIn++;
      return password === current ? { userId: owner } : { code: "invalid_credentials" };
    },
    async updatePassword(next) {
      calls.update.push(next);
      return null;
    },
    async endTemporarySession() {
      calls.ended++;
    },
  };
  return { port, calls };
}

const alice = { id: ALICE, email: "alice@example.com" };

test("şifre: mevcut şifre doğruysa yeni şifre yazılır ve geçici oturum kapanır", async () => {
  const { port, calls } = fakePassword();
  assert.deepEqual(await changePassword(port, alice, { currentPassword: "eski-sifre-1", newPassword: "yeni-sifre-2" }), { ok: true });
  assert.deepEqual(calls.update, ["yeni-sifre-2"]);
  assert.equal(calls.ended, 1);
});

test("şifre: mevcut şifre yanlışsa ya da oturum başka kullanıcınınsa şifre değişmez", async () => {
  const wrong = fakePassword();
  assert.deepEqual(await changePassword(wrong.port, alice, { currentPassword: "yanlis", newPassword: "yeni-sifre-2" }), {
    ok: false,
    error: "wrongPassword",
  });
  assert.deepEqual(wrong.calls.update, []);

  const other = fakePassword("eski-sifre-1", BOB);
  assert.deepEqual(await changePassword(other.port, alice, { currentPassword: "eski-sifre-1", newPassword: "yeni-sifre-2" }), {
    ok: false,
    error: "failed",
  });
  assert.deepEqual(other.calls.update, []);
  assert.equal(other.calls.ended, 1);
});

test("şifre: kısa, aynı ya da eksik şifre modele/Supabase'e gitmeden reddedilir", async () => {
  const { port, calls } = fakePassword();
  assert.deepEqual(await changePassword(port, alice, { currentPassword: "eski-sifre-1", newPassword: "kisa" }), { ok: false, error: "passwordTooShort" });
  assert.deepEqual(await changePassword(port, alice, { currentPassword: "eski-sifre-1", newPassword: "eski-sifre-1" }), {
    ok: false,
    error: "samePassword",
  });
  assert.deepEqual(await changePassword(port, alice, { currentPassword: "", newPassword: "yeni-sifre-2" }), { ok: false, error: "passwordRequired" });
  assert.deepEqual(await changePassword(port, alice, null), { ok: false, error: "invalidInput" });
  assert.equal(calls.signIn, 0);
});
