import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { evaluateJobQuota, evaluateQuota, quotaConfigFromEnv, quotaStatus, type OrgQuota } from "../ideas/quota.ts";
import { isBatchOwner } from "../batches/access.ts";
import { adminGate } from "./admin-gate.ts";
import { InviteInputSchema, OrgInputSchema, OrgPatchSchema } from "./admin-schemas.ts";
import { inviteErrorKey } from "./invite-errors.ts";
import {
  checkInvitation,
  generateInviteToken,
  hashInviteToken,
  inviteExpiresAt,
  invitationStatus,
  isInviteTokenShape,
  type InvitationRow,
} from "./invite-token.ts";
import { isMissingSchema, loadMembership } from "./membership.ts";
import { countOrgUsage, evaluateOrgQuota, nextUtcMonthIso, orgRemaining, startOfUtcMonthIso, type OrgLimits } from "./org-quota.ts";
import { isAdminUser, isOpenSignup } from "./policy.ts";
import { clientKey, createRateLimiter } from "./rate-limit.ts";

// Kurum, davet, kurum kotası, yönetim kapısı (docs/orgs.md). Ağ yok; veritabanı sahte istemci.
// Kullanıcı id'leri, e-postalar ve kurumlar ÖRNEK veridir.

const webDir = join(import.meta.dirname, "..", "..", "..");
const repoDir = join(webDir, "..");
const NOW = new Date("2026-12-24T12:00:00Z");
const ME = "11111111-aaaa-4aaa-8aaa-000000000001";
const ADMIN = "22222222-bbbb-4bbb-8bbb-000000000002";

const ORG: OrgLimits = {
  id: "org-ornek",
  name: "Örnek Kurum",
  market_region: "TR",
  monthly_scan_quota: 10,
  monthly_deep_quota: 2,
  monthly_doc_quota: 20,
  monthly_budget_usd: 5,
  claude_enabled: true,
};

const invitation = (over: Partial<InvitationRow> = {}): InvitationRow => ({
  id: "inv-1",
  org_id: ORG.id,
  email: "ornek@kurum.example",
  role: "member",
  expires_at: inviteExpiresAt(NOW),
  accepted_at: null,
  revoked_at: null,
  ...over,
});

// ---------- Davet tokenı ----------

test("token: 32 bayt rastgele (base64url, 43 karakter), sadece sha256 özeti saklanır", () => {
  const a = generateInviteToken();
  const b = generateInviteToken();
  assert.notEqual(a.token, b.token);
  assert.ok(isInviteTokenShape(a.token));
  assert.equal(a.token.length, 43);
  assert.match(a.hash, /^[0-9a-f]{64}$/);
  assert.equal(a.hash, hashInviteToken(a.token));
  assert.notEqual(a.hash, a.token);
  for (const bad of ["", "kisa", `${a.token}x`, a.token.replace(/.$/, "!"), null, 42]) assert.equal(isInviteTokenShape(bad), false);
});

test("davet: geçerli / süresi geçmiş / kullanılmış / iptal / yok / e-posta uyuşmazlığı", () => {
  assert.equal(checkInvitation(invitation(), NOW, "ornek@kurum.example").ok, true);
  // Büyük harf ve boşluk farkı önemsiz
  assert.equal(checkInvitation(invitation(), NOW, "  Ornek@Kurum.EXAMPLE ").ok, true);
  // E-posta verilmezse (davet sayfası ön kontrolü) sadece geçerlilik
  assert.equal(checkInvitation(invitation(), NOW).ok, true);
  assert.deepEqual(checkInvitation(invitation({ expires_at: "2026-12-24T11:59:59Z" }), NOW, "ornek@kurum.example"), { ok: false, error: "expired" });
  assert.deepEqual(checkInvitation(invitation({ accepted_at: "2026-12-20T00:00:00Z" }), NOW, "ornek@kurum.example"), { ok: false, error: "used" });
  assert.deepEqual(checkInvitation(invitation({ revoked_at: "2026-12-20T00:00:00Z" }), NOW, "ornek@kurum.example"), { ok: false, error: "revoked" });
  assert.deepEqual(checkInvitation(null, NOW, "ornek@kurum.example"), { ok: false, error: "notFound" });
  assert.deepEqual(checkInvitation(invitation(), NOW, "baska@kurum.example"), { ok: false, error: "emailMismatch" });
  // 7 gün
  assert.equal(inviteExpiresAt(NOW), "2026-12-31T12:00:00.000Z");
  assert.equal(invitationStatus(invitation(), NOW), "pending");
  assert.equal(invitationStatus(invitation({ accepted_at: "2026-12-20T00:00:00Z" }), NOW), "accepted");
});

test("davet hataları: geçersizlik nedeni ayırt edilmez (token tahminine ipucu yok)", () => {
  for (const error of ["notFound", "expired", "used", "revoked"] as const) assert.equal(inviteErrorKey(error), "inviteInvalid");
  assert.equal(inviteErrorKey("emailMismatch"), "inviteEmailMismatch");
  assert.equal(inviteErrorKey("emailExists"), "inviteEmailExists");
  assert.equal(inviteErrorKey("failed"), "unknown");
});

// ---------- Kayıt ve yönetici politikası ----------

test("kayıt: varsayılan KAPALI; sadece SRA_OPEN_SIGNUP=1 açar", () => {
  assert.equal(isOpenSignup({}), false);
  for (const value of ["", "0", "true", "yes"]) assert.equal(isOpenSignup({ SRA_OPEN_SIGNUP: value }), false);
  assert.equal(isOpenSignup({ SRA_OPEN_SIGNUP: "1" }), true);
});

test("kayıt kapalıyken davetsiz signUp reddedilir: eylem önce isOpenSignup'a bakar, davet tokenı ister", () => {
  const source = readFileSync(join(webDir, "src", "lib", "auth", "actions.ts"), "utf8");
  const signUp = source.slice(source.indexOf("export async function signUp("));
  const gate = signUp.indexOf("if (!isOpenSignup(process.env)) return signUpWithInvite(");
  assert.ok(gate > 0, "signUp kayıt kapısını kontrol etmeli");
  assert.ok(gate < signUp.indexOf("supabase.auth.signUp("), "kapı Supabase kaydından önce olmalı");
  assert.match(source, /if \(!token\) return \{ error: "signupClosed", values \};/);
});

test("yönetici: sadece SRA_ADMIN_USER_IDS; diğerlerine ve oturumsuza 404, hız sınırı 429", () => {
  const env = { SRA_ADMIN_USER_IDS: ` ${ADMIN.toUpperCase()} , başka-id ` };
  assert.equal(isAdminUser(ADMIN, env), true);
  assert.equal(isAdminUser(ME, env), false);
  assert.equal(isAdminUser(ADMIN, {}), false);
  const limiter = createRateLimiter(2, 60_000);
  assert.deepEqual(adminGate(ME, env, limiter, 0), { ok: false, status: 404 });
  assert.deepEqual(adminGate(null, env, limiter, 0), { ok: false, status: 404 });
  assert.deepEqual(adminGate(ADMIN, {}, limiter, 0), { ok: false, status: 404 });
  assert.deepEqual(adminGate(ADMIN, env, limiter, 0), { ok: true, userId: ADMIN });
  assert.deepEqual(adminGate(ADMIN, env, limiter, 1), { ok: true, userId: ADMIN });
  assert.deepEqual(adminGate(ADMIN, env, limiter, 2), { ok: false, status: 429 });
  // Yönetici olmayan istekler sınırı tüketmez (404 önce)
  assert.deepEqual(adminGate(ME, env, limiter, 3), { ok: false, status: 404 });
});

test("yönetim sayfası ve uçları: yönetici değilse 404 (notFound / requireAdminRequest)", () => {
  const page = readFileSync(join(webDir, "src", "app", "[locale]", "(app)", "admin", "page.tsx"), "utf8");
  assert.match(page, /if \(!isAdminUser\(user\.id, process\.env\)\) notFound\(\);/);
  assert.ok(page.indexOf("notFound()") < page.indexOf("loadAdminOrgs()"), "veri yönetici kontrolünden sonra okunmalı");
  for (const route of [
    ["orgs", "route.ts"],
    ["orgs", "[id]", "route.ts"],
    ["orgs", "[id]", "invitations", "route.ts"],
    ["invitations", "[id]", "route.ts"],
  ]) {
    const source = readFileSync(join(webDir, "src", "app", "api", "admin", ...route), "utf8");
    const gate = source.indexOf("const gate = await requireAdminRequest(request);");
    assert.ok(gate > 0, route.join("/"));
    assert.ok(gate < source.indexOf("createAdminClient()"), `${route.join("/")}: service role kontrolden sonra`);
  }
});

test("hız sınırı: pencere içinde limit, pencere sonunda sıfırlanır; istemci anahtarı", () => {
  const limit = createRateLimiter(2, 1000);
  assert.deepEqual([limit("a", 0), limit("a", 10), limit("a", 20), limit("b", 20), limit("a", 1000)], [true, true, false, true, true]);
  assert.equal(clientKey(new Headers({ "x-forwarded-for": "203.0.113.5, 10.0.0.1" })), "203.0.113.5");
  assert.equal(clientKey(new Headers({ "x-real-ip": "203.0.113.9" })), "203.0.113.9");
  assert.equal(clientKey(new Headers()), "unknown");
});

test("yönetim gövdeleri: negatif kota / bütçe ve boş ad reddedilir, e-posta küçük harfe", () => {
  const valid = { name: "Örnek", market_region: "US", monthly_scan_quota: 5, monthly_deep_quota: 1, monthly_doc_quota: 10, monthly_budget_usd: 2.5, claude_enabled: false };
  assert.ok(OrgInputSchema.safeParse(valid).success);
  for (const bad of [{ monthly_scan_quota: -1 }, { monthly_budget_usd: -0.01 }, { name: " " }, { market_region: "DE" }, { monthly_deep_quota: 1.5 }]) {
    assert.equal(OrgInputSchema.safeParse({ ...valid, ...bad }).success, false, JSON.stringify(bad));
  }
  assert.ok(OrgPatchSchema.safeParse({ claude_enabled: true }).success);
  assert.equal(OrgPatchSchema.safeParse({}).success, false);
  assert.deepEqual(InviteInputSchema.parse({ email: "Ornek@Kurum.Example" }), { email: "ornek@kurum.example", role: "member" });
  assert.equal(InviteInputSchema.safeParse({ email: "eposta-degil" }).success, false);
});

// ---------- Kurum kotası ve bütçe ----------

test("ay: UTC takvim ayı", () => {
  assert.equal(startOfUtcMonthIso(NOW), "2026-12-01T00:00:00.000Z");
  assert.equal(nextUtcMonthIso(NOW), "2027-01-01T00:00:00.000Z");
});

test("kurum kullanımı: başarısız işler sayılmaz ama harcamaları bütçeye girer; önceki ay hariç", () => {
  const usage = countOrgUsage(
    [
      { type: "scan", status: "done", created_at: "2026-12-02T00:00:00Z", spent_usd: "0.10" },
      { type: "scan", status: "failed", created_at: "2026-12-03T00:00:00Z", spent_usd: 0.05 },
      { type: "deep", status: "running", created_at: "2026-12-04T00:00:00Z", spent_usd: 0.5 },
      { type: "scan", status: "done", created_at: "2026-11-30T23:59:59Z", spent_usd: 9 },
    ],
    3,
    NOW,
  );
  assert.deepEqual(usage, { scan: 1, deep: 1, doc: 3, spentUsd: 0.65 });
});

test("kurum aylık kotası: tarama / derin / belge sınırı, toplu sayım, bütçe önce", () => {
  const usage = { scan: 9, deep: 2, doc: 19, spentUsd: 1 };
  assert.deepEqual(evaluateOrgQuota("scan", usage, ORG), { ok: true });
  assert.deepEqual(evaluateOrgQuota("scan", usage, ORG, 2), { ok: false, error: "orgMonthlyLimit", used: 9, limit: 10 });
  assert.deepEqual(evaluateOrgQuota("deep", usage, ORG), { ok: false, error: "orgMonthlyDeepLimit", used: 2, limit: 2 });
  assert.deepEqual(evaluateOrgQuota("doc", usage, ORG), { ok: true });
  assert.deepEqual(evaluateOrgQuota("doc", usage, ORG, 2), { ok: false, error: "orgDocLimit", used: 19, limit: 20 });
  // Bütçe doldu: hak kalsa da yeni iş açılmaz (belge yüklemesi iş değil)
  const broke = { scan: 0, deep: 0, doc: 0, spentUsd: 5 };
  assert.deepEqual(evaluateOrgQuota("scan", broke, ORG), { ok: false, error: "orgBudget" });
  assert.deepEqual(evaluateOrgQuota("deep", broke, ORG), { ok: false, error: "orgBudget" });
  assert.deepEqual(evaluateOrgQuota("doc", broke, ORG), { ok: true });
  const left = orgRemaining(ORG, { scan: 4, deep: 0, doc: 25, spentUsd: 1.239 }, NOW);
  assert.deepEqual([left.scan.remaining, left.deep.remaining, left.doc.remaining, left.budget.remainingUsd], [6, 2, 0, 3.76]);
  assert.equal(left.resetsAt, "2027-01-01T00:00:00.000Z");
});

test("kurum üyesi: kişisel GÜNLÜK kota yerine kurumun aylık kotası; global sınır yine geçerli", () => {
  const config = quotaConfigFromEnv({});
  // Kişisel günlük sınır (3) aşılmış ama kurumda hak var: izin
  const busyDay = { scan: 7, deep: 3, global: 10 };
  const org: OrgQuota = { limits: ORG, usage: { scan: 7, deep: 0, doc: 0, spentUsd: 0.5 } };
  assert.deepEqual(evaluateJobQuota("scan", busyDay, ME, config, org), { ok: true });
  assert.deepEqual(evaluateJobQuota("scan", busyDay, ME, config, { ...org, usage: { ...org.usage, scan: 10 } }), {
    ok: false,
    error: "orgMonthlyLimit",
    used: 10,
    limit: 10,
  });
  assert.deepEqual(evaluateJobQuota("deep", busyDay, ME, config, { ...org, usage: { ...org.usage, spentUsd: 5.01 } }), { ok: false, error: "orgBudget" });
  assert.deepEqual(evaluateJobQuota("scan", { ...busyDay, global: 30 }, ME, config, org), { ok: false, error: "globalLimit" });
  // Toplu değerlendirme (kişisel sınır atlanır) kurum kotasını atlamaz
  assert.deepEqual(evaluateJobQuota("scan", busyDay, ME, config, org, { userLimits: false, count: 4 }), {
    ok: false,
    error: "orgMonthlyLimit",
    used: 7,
    limit: 10,
  });
  // SRA_QUOTA_BYPASS_USER_IDS hiçbir sınıra takılmaz (değişmedi)
  const bypass = quotaConfigFromEnv({ SRA_QUOTA_BYPASS_USER_IDS: ME });
  assert.deepEqual(evaluateJobQuota("scan", { ...busyDay, global: 99 }, ME, bypass, { ...org, usage: { ...org.usage, spentUsd: 99 } }), { ok: true });
  // Arayüz durumu kurumun aylık sayıları; bütçe dolunca kalan 0
  const status = quotaStatus(busyDay, ME, config, org);
  assert.deepEqual([status.scan, status.deep.remaining, status.unlimited], [{ used: 7, limit: 10, remaining: 3 }, 2, false]);
  assert.equal(quotaStatus(busyDay, ME, config, { ...org, usage: { ...org.usage, spentUsd: 5 } }).scan.remaining, 0);
});

test("kurumsuz kullanıcı: günlük kota bugünküyle AYNI (evaluateJobQuota = evaluateQuota)", () => {
  const config = quotaConfigFromEnv({});
  const cases = [
    { scan: 0, deep: 0, global: 0 },
    { scan: 3, deep: 0, global: 3 },
    { scan: 1, deep: 1, global: 2 },
    { scan: 0, deep: 0, global: 30 },
  ];
  for (const usage of cases) {
    for (const kind of ["scan", "deep"] as const) {
      for (const options of [{}, { userLimits: false }, { count: 2 }]) {
        assert.deepEqual(evaluateJobQuota(kind, usage, ME, config, null, options), evaluateQuota(kind, usage, ME, config, options));
      }
    }
    assert.deepEqual(quotaStatus(usage, ME, config, null), quotaStatus(usage, ME, config));
  }
  assert.deepEqual(evaluateJobQuota("scan", { scan: 3, deep: 0, global: 3 }, ME, config, null), { ok: false, error: "dailyLimit", used: 3, limit: 3 });
});

test("global günlük sınır: SRA_GLOBAL_DAILY_JOBS (varsayılan 30; eski ad hâlâ okunur)", () => {
  assert.equal(quotaConfigFromEnv({}).globalLimit, 30);
  assert.equal(quotaConfigFromEnv({ SRA_GLOBAL_DAILY_JOBS: "50" }).globalLimit, 50);
  assert.equal(quotaConfigFromEnv({ SRA_GLOBAL_DAILY_JOB_LIMIT: "40" }).globalLimit, 40);
  assert.equal(quotaConfigFromEnv({ SRA_GLOBAL_DAILY_JOBS: "50", SRA_GLOBAL_DAILY_JOB_LIMIT: "40" }).globalLimit, 50);
});

// ---------- Üyelik (sahte istemci) ----------

function membershipClient(result: { data: unknown; error: { code?: string; message: string } | null }) {
  const builder = {
    select: () => builder,
    eq: () => builder,
    maybeSingle: async () => result,
  };
  return { from: () => builder } as unknown as Parameters<typeof loadMembership>[0];
}

test("üyelik: kurum ve rol okunur; tablo yoksa (migration uygulanmamış) kurumsuz sayılır", async () => {
  const row = { role: "owner", organizations: { ...ORG, monthly_budget_usd: "5.00" } };
  assert.deepEqual(await loadMembership(membershipClient({ data: row, error: null }), ME), { role: "owner", org: ORG });
  assert.equal(await loadMembership(membershipClient({ data: null, error: null }), ME), null);
  const warnings: string[] = [];
  for (const code of ["42P01", "PGRST205", "PGRST200"]) {
    assert.equal(await loadMembership(membershipClient({ data: null, error: { code, message: "yok" } }), ME, (m) => warnings.push(m)), null);
  }
  assert.ok(warnings.every((w) => w.includes("20261224000002")));
  assert.ok(isMissingSchema({ code: "42703" }));
  await assert.rejects(loadMembership(membershipClient({ data: null, error: { code: "57014", message: "zaman aşımı" } }), ME));
});

// ---------- Kurum izolasyonu ----------

test("kurum izolasyonu: üye sadece KENDİ kurumunun gruplarını okur; yazma sahibine", () => {
  const sql = readFileSync(join(repoDir, "supabase", "migrations", "20261224000002_organizations.sql"), "utf8");
  // Okuma politikası kullanıcının kurumuna bağlı (başka kurumun org_id'si eşleşmez); org_id null ise yok
  for (const table of ["ideas", "evaluation_batches"]) {
    assert.match(
      sql,
      new RegExp(`on public\\.${table} for select to authenticated\\s+using \\(org_id is not null and org_id = \\(select public\\.my_org_id\\(\\)\\)\\);`),
    );
  }
  for (const table of ["idea_versions", "jobs", "agent_runs", "sources", "reports"]) {
    assert.match(sql, new RegExp(`on public\\.${table} for select to authenticated`));
  }
  assert.equal((sql.match(/i\.org_id is not null and i\.org_id = \(select public\.my_org_id\(\)\)/g) ?? []).length, 5);
  // Sadece SELECT politikası eklenir; mevcut politikalar değişmez, yazma politikası yok
  assert.doesNotMatch(sql, /for (insert|update|delete|all)\b/i);
  assert.doesNotMatch(sql, /(drop|alter) policy|disable row level security/i);
  // org_id trigger'la sahibin kurumundan yazılır, sonra değişmez
  assert.match(sql, /new\.org_id := \(select m\.org_id from public\.organization_members m where m\.user_id = owner\);/);
  assert.match(sql, /before update of org_id on public\.evaluation_batches/);
  // Uygulama tarafı: başkasının grubunda yazma 404 (sahip kontrolü)
  assert.equal(isBatchOwner({ owner_id: ME }, ME), true);
  assert.equal(isBatchOwner({ owner_id: ADMIN }, ME), false);
});

test("migration: kurum tabloları, tek kurum, token özeti, servis rolü dışı erişim yok, kayıt kapısı", () => {
  const sql = readFileSync(join(repoDir, "supabase", "migrations", "20261224000002_organizations.sql"), "utf8");
  for (const table of ["organizations", "organization_members", "invitations", "app_settings"]) {
    assert.match(sql, new RegExp(`create table public\\.${table} \\(`));
    assert.match(sql, new RegExp(`alter table public\\.${table} enable row level security;`));
  }
  assert.match(sql, /market_region\s+text not null default 'US' check \(market_region in \('TR', 'US'\)\)/);
  assert.match(sql, /claude_enabled\s+boolean not null default false/);
  assert.match(sql, /constraint organization_members_user_unique unique \(user_id\)/);
  assert.match(sql, /token_hash\s+text not null unique check \(token_hash ~ '\^\[0-9a-f\]\{64\}\$'\)/);
  assert.match(sql, /expires_at\s+timestamptz not null default \(now\(\) \+ interval '7 days'\)/);
  assert.doesNotMatch(sql, /\btoken\s+text/);
  assert.match(sql, /revoke all on public\.invitations from anon, authenticated;/);
  assert.match(sql, /revoke all on public\.app_settings from anon, authenticated;/);
  assert.doesNotMatch(sql, /grant (insert|update|delete)/i);
  // Kayıt kapısı: varsayılan kapalı; sadece açık kayıt ya da sunucunun ayırdığı geçerli davet
  assert.match(sql, /open_signup boolean not null default false/);
  assert.match(sql, /before insert on auth\.users/);
  assert.match(sql, /and i\.accepted_at is null\s+and i\.revoked_at is null\s+and i\.expires_at > now\(\)\s+and i\.claimed_at > now\(\) - interval '15 minutes'/);
  assert.match(sql, /raise exception 'signup_closed/);
  // Kişisel veri olarak sadece e-posta (davette)
  assert.doesNotMatch(sql, /\b(phone|address|birth)/i);
});

test("migration: set_owner_org_id tabloya göre IF dallarıyla ayrılır (new.* alanları tek ifadede karışmaz)", () => {
  const sql = readFileSync(join(repoDir, "supabase", "migrations", "20261224000002_organizations.sql"), "utf8");
  const body = /create function public\.set_owner_org_id\(\)[\s\S]*?as \$\$([\s\S]*?)\$\$;/.exec(sql)?.[1].replace(/--.*$/gm, "");
  assert.ok(body, "set_owner_org_id bulunamadı");
  // İki dal: ideas -> user_id, diğeri (evaluation_batches) -> owner_id
  assert.match(
    body,
    /if tg_table_name = 'ideas' then\s+owner := new\.user_id;\s+else\s+owner := new\.owner_id;\s+end if;/,
  );
  // plpgsql bir ifadedeki tüm new.* alanlarını çözer: iki tablonun sahip alanı aynı deyimde olamaz
  for (const statement of body.split(";")) {
    assert.ok(!(statement.includes("new.user_id") && statement.includes("new.owner_id")), statement.trim());
  }
  assert.doesNotMatch(body, /\bcase\b/i);
  // Trigger sadece bu iki tabloda; üçüncü bir tablo eklenirse dallar gözden geçirilmeli
  const tables = [...sql.matchAll(/before insert on public\.(\w+)\s+for each row execute function public\.set_owner_org_id\(\)/g)];
  assert.deepEqual(tables.map((m) => m[1]).sort(), ["evaluation_batches", "ideas"]);
});

test("migration'lar: tırnaklı adlar 63 baytı aşmaz (Postgres keser; Türkçe harf 2 bayt)", () => {
  const dir = join(repoDir, "supabase", "migrations");
  for (const file of readdirSync(dir).filter((name) => name.endsWith(".sql"))) {
    const sql = readFileSync(join(dir, file), "utf8").replace(/--.*$/gm, "");
    for (const [, name] of sql.matchAll(/"([^"\n]+)"/g)) {
      assert.ok(Buffer.byteLength(name, "utf8") <= 63, `${file}: "${name}" ${Buffer.byteLength(name, "utf8")} bayt`);
    }
  }
});

/** Migration'ları sırayla okur: public tablolar ve service_role'e açıkça verilen tablo izinleri */
function serviceRoleGrants(files: string[]): Map<string, Set<string>> {
  const grants = new Map<string, Set<string>>();
  for (const file of files) {
    const sql = file.replace(/--.*$/gm, "");
    for (const [, table] of sql.matchAll(/create table (?:if not exists )?public\.(\w+)/gi)) grants.set(table, new Set());
    // Tablo izni: "on public.a, public.b to ..." ("on function ..." eşleşmez)
    const grantRe = /\bgrant\s+([a-z,\s]+?)\s+on\s+(?:table\s+)?(public\.\w+(?:\s*,\s*public\.\w+)*)\s+to\s+([\w\s,]+);/gi;
    for (const [, privileges, tables, roles] of sql.matchAll(grantRe)) {
      if (!/\bservice_role\b/i.test(roles)) continue;
      for (const [, table] of tables.matchAll(/public\.(\w+)/gi)) {
        for (const privilege of privileges.toLowerCase().split(",")) grants.get(table)?.add(privilege.trim());
      }
    }
  }
  return grants;
}

test("migration'lar: public şemadaki her tablonun service_role için açık grant'i var", () => {
  const dir = join(repoDir, "supabase", "migrations");
  const names = readdirSync(dir).filter((name) => name.endsWith(".sql")).sort();
  const read = (list: string[]) => list.map((name) => readFileSync(join(dir, name), "utf8"));
  const missing = (grants: Map<string, Set<string>>) => [...grants].filter(([, p]) => !p.has("select")).map(([t]) => t).sort();

  const grants = serviceRoleGrants(read(names));
  assert.ok(grants.size >= 15, "tablolar bulunamadı");
  assert.deepEqual(missing(grants), []);
  for (const table of ["organizations", "organization_members", "invitations"]) {
    assert.deepEqual([...grants.get(table)!].sort(), ["delete", "insert", "select", "update"]);
  }
  assert.deepEqual([...grants.get("app_settings")!].sort(), ["select", "update"]);

  // Kontrol gerçek hatayı yakalıyor: düzeltme migration'ı olmadan 4 tablo eksik çıkar
  const before = serviceRoleGrants(read(names.filter((name) => !name.startsWith("20261224000003"))));
  assert.deepEqual(missing(before), ["app_settings", "invitations", "organization_members", "organizations"]);
});
