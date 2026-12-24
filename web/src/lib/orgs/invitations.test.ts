import { test } from "node:test";
import assert from "node:assert/strict";
import { generateInviteToken, inviteExpiresAt } from "./invite-token.ts";
import { joinWithInvite, registerWithInvite } from "./invitations.ts";

// Davetle kayıt ve katılım (lib/orgs/invitations.ts). Ağ yok; Supabase sahte istemci: tablolar
// bellekte, sorgu zinciri (eq / is / gt / or) basitçe uygulanır. Veriler ÖRNEKTİR.

const NOW = new Date("2026-12-24T12:00:00Z");
const NEW_USER = "33333333-cccc-4ccc-8ccc-000000000003";

type Row = Record<string, unknown>;

function fakeAdmin(invitations: Row[], options: { createError?: { code: string }; memberError?: { code: string } } = {}) {
  const members: Row[] = [];
  const calls = { created: [] as Row[], deleted: [] as string[] };

  function query(table: string) {
    const rows = table === "invitations" ? invitations : members;
    const filters: ((row: Row) => boolean)[] = [];
    let update: Row | null = null;
    let remove = false;
    const run = () => rows.filter((row) => filters.every((f) => f(row)));
    const builder = {
      select: () => builder,
      update: (values: Row) => ((update = values), builder),
      delete: () => ((remove = true), builder),
      insert: async (row: Row) => {
        if (options.memberError) return { error: options.memberError };
        if (members.some((m) => m.user_id === row.user_id)) return { error: { code: "23505" } };
        members.push(row);
        return { error: null };
      },
      eq: (column: string, value: unknown) => (filters.push((row) => row[column] === value), builder),
      is: (column: string) => (filters.push((row) => row[column] == null), builder),
      gt: (column: string, value: string) => (filters.push((row) => String(row[column]) > value), builder),
      or: (expr: string) => {
        const stale = expr.split("claimed_at.lt.")[1];
        filters.push((row) => row.claimed_at == null || String(row.claimed_at) < stale);
        return builder;
      },
      maybeSingle: async () => ({ data: run()[0] ?? null, error: null }),
      then(resolve: (value: unknown) => void) {
        const hit = run();
        if (remove) for (const row of hit) rows.splice(rows.indexOf(row), 1);
        if (update) for (const row of hit) Object.assign(row, update);
        resolve({ data: hit.map((row) => ({ id: row.id })), error: null });
      },
    };
    return builder;
  }

  const admin = {
    from: query,
    auth: {
      admin: {
        createUser: async (input: Row) => {
          calls.created.push(input);
          if (options.createError) return { data: { user: null }, error: options.createError };
          return { data: { user: { id: NEW_USER } }, error: null };
        },
        deleteUser: async (id: string) => {
          calls.deleted.push(id);
          return { error: null };
        },
      },
    },
  } as unknown as Parameters<typeof registerWithInvite>[0];
  return { admin, members, calls };
}

function invite(over: Row = {}) {
  const { token, hash } = generateInviteToken();
  const row: Row = {
    id: "inv-1",
    org_id: "org-ornek",
    email: "ornek@kurum.example",
    role: "member",
    token_hash: hash,
    expires_at: inviteExpiresAt(NOW),
    claimed_at: null,
    accepted_at: null,
    revoked_at: null,
    organizations: { name: "Örnek Kurum" },
    ...over,
  };
  return { token, row };
}

const signup = (token: string, email = "ornek@kurum.example") => ({ token, name: "Örnek Kişi", email, password: "ornek-sifre-123", locale: "tr" });

test("geçerli davet: hesap (onaylı e-posta) + üyelik + davet kullanıldı", async () => {
  const { token, row } = invite();
  const { admin, members, calls } = fakeAdmin([row]);
  assert.deepEqual(await registerWithInvite(admin, signup(token, "Ornek@Kurum.example"), NOW), { ok: true, userId: NEW_USER, orgName: "Örnek Kurum" });
  assert.equal(calls.created.length, 1);
  assert.equal(calls.created[0].email, "ornek@kurum.example");
  assert.equal(calls.created[0].email_confirm, true);
  assert.deepEqual(members, [{ org_id: "org-ornek", user_id: NEW_USER, role: "member" }]);
  assert.equal(row.accepted_at, NOW.toISOString());
  assert.equal(row.claimed_at, NOW.toISOString());
  // Tek kullanımlık: aynı link ikinci kez kullanılamaz
  assert.deepEqual(await registerWithInvite(admin, signup(token), NOW), { ok: false, error: "used" });
  assert.equal(calls.created.length, 1);
});

test("süresi geçmiş / iptal / kullanılmış / yanlış token / e-posta uyuşmazlığı: hesap AÇILMAZ", async () => {
  const cases: [Row, string, string | undefined, string][] = [
    [{ expires_at: "2026-12-24T11:00:00Z" }, "expired", undefined, "süresi geçmiş"],
    [{ revoked_at: "2026-12-23T00:00:00Z" }, "revoked", undefined, "iptal"],
    [{ accepted_at: "2026-12-23T00:00:00Z" }, "used", undefined, "kullanılmış"],
    [{}, "emailMismatch", "baska@kurum.example", "e-posta farklı"],
  ];
  for (const [over, error, email, label] of cases) {
    const { token, row } = invite(over);
    const { admin, calls, members } = fakeAdmin([row]);
    assert.deepEqual(await registerWithInvite(admin, signup(token, email), NOW), { ok: false, error }, label);
    assert.equal(calls.created.length, 0, label);
    assert.equal(members.length, 0, label);
  }
  const { row } = invite();
  const { admin, calls } = fakeAdmin([row]);
  // Başka bir (geçerli biçimde) token ve biçimi bozuk token
  assert.deepEqual(await registerWithInvite(admin, signup(generateInviteToken().token), NOW), { ok: false, error: "notFound" });
  assert.deepEqual(await registerWithInvite(admin, signup("kisa"), NOW), { ok: false, error: "notFound" });
  assert.equal(calls.created.length, 0);
});

test("aynı anda iki kayıt: davet başka istekte ayrılmışsa (15 dk içinde) ikinci istek reddedilir", async () => {
  const { token, row } = invite({ claimed_at: "2026-12-24T11:55:00Z" });
  const { admin, calls } = fakeAdmin([row]);
  assert.deepEqual(await registerWithInvite(admin, signup(token), NOW), { ok: false, error: "used" });
  assert.equal(calls.created.length, 0);
  // Eski (15 dakikadan önce) ayırma yeniden ayrılabilir
  row.claimed_at = "2026-12-24T11:00:00Z";
  assert.equal((await registerWithInvite(admin, signup(token), NOW)).ok, true);
});

test("hesap zaten varsa emailExists; üyelik yazılamazsa açılan hesap geri silinir", async () => {
  const first = invite();
  const exists = fakeAdmin([first.row], { createError: { code: "email_exists" } });
  assert.deepEqual(await registerWithInvite(exists.admin, signup(first.token), NOW), { ok: false, error: "emailExists" });
  assert.equal(first.row.accepted_at, null);

  const second = invite();
  const broken = fakeAdmin([second.row], { memberError: { code: "XX000" } });
  assert.deepEqual(await registerWithInvite(broken.admin, signup(second.token), NOW), { ok: false, error: "failed" });
  assert.deepEqual(broken.calls.deleted, [NEW_USER]);
  assert.equal(second.row.accepted_at, null);
});

test("mevcut hesap katılımı: e-posta aynı olmalı; başka kuruma üyeyse alreadyMember", async () => {
  const { token, row } = invite();
  const { admin, members } = fakeAdmin([row]);
  assert.deepEqual(await joinWithInvite(admin, token, { id: NEW_USER, email: "baska@kurum.example" }, NOW), { ok: false, error: "emailMismatch" });
  assert.equal(members.length, 0);
  assert.deepEqual(await joinWithInvite(admin, token, { id: NEW_USER, email: "ornek@kurum.example" }, NOW), { ok: true, orgName: "Örnek Kurum" });
  assert.equal(row.accepted_at, NOW.toISOString());

  const other = invite({ id: "inv-2", org_id: "org-diger" });
  const again = fakeAdmin([other.row]);
  again.members.push({ org_id: "org-ornek", user_id: NEW_USER, role: "member" });
  assert.deepEqual(await joinWithInvite(again.admin, other.token, { id: NEW_USER, email: "ornek@kurum.example" }, NOW), { ok: false, error: "alreadyMember" });
  assert.equal(other.row.accepted_at, null);
});
