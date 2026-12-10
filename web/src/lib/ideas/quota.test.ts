import { test } from "node:test";
import assert from "node:assert/strict";
import {
  countUsage,
  evaluateQuota,
  quotaConfigFromEnv,
  quotaDeniedBody,
  quotaStatus,
  quotaView,
  type QuotaJob,
} from "./quota.ts";

// Günlük kota kuralları. Kullanıcı id'leri ve işler ÖRNEK veridir.

const ME = "user-me";
const OTHER = "user-other";
// 25 Kasım 2026 14:00 İstanbul (UTC+3); gün 24 Kasım 21:00 UTC'de başladı
const NOW = new Date("2026-11-25T11:00:00Z");
const TODAY = "2026-11-25T08:00:00Z";
const config = quotaConfigFromEnv({});

const job = (over: Partial<QuotaJob> = {}): QuotaJob => ({ type: "scan", status: "done", created_at: TODAY, user_id: ME, ...over });
const jobs = (n: number, over: Partial<QuotaJob> = {}) => Array.from({ length: n }, () => job(over));

test("env: varsayılanlar 3 tarama, 1 derin, 30 global; geçersiz değer varsayılana düşer, 0 geçerli", () => {
  assert.deepEqual({ ...config, bypassUserIds: [...config.bypassUserIds] }, { scanLimit: 3, deepLimit: 1, globalLimit: 30, bypassUserIds: [] });
  const custom = quotaConfigFromEnv({
    SRA_DAILY_SCAN_LIMIT: "5",
    SRA_DAILY_DEEP_LIMIT: "0",
    SRA_GLOBAL_DAILY_JOB_LIMIT: "abc",
    SRA_QUOTA_BYPASS_USER_IDS: " a , b,,",
  });
  assert.equal(custom.scanLimit, 5);
  assert.equal(custom.deepLimit, 0);
  assert.equal(custom.globalLimit, 30);
  assert.deepEqual([...custom.bypassUserIds], ["a", "b"]);
  assert.equal(quotaConfigFromEnv({ SRA_DAILY_SCAN_LIMIT: "-1" }).scanLimit, 3);
});

test("limit altı: 2 tarama sonrası üçüncü açılabilir, kalan 1 tarama ve 1 derin", () => {
  const usage = countUsage(jobs(2), ME, NOW);
  assert.deepEqual(usage, { scan: 2, deep: 0, global: 2 });
  assert.deepEqual(evaluateQuota("scan", usage, ME, config), { ok: true });
  const status = quotaStatus(usage, ME, config);
  assert.equal(status.scan.remaining, 1);
  assert.equal(status.deep.remaining, 1);
  assert.equal(status.systemBusy, false);
});

test("limit dolu: 3/3 taramada dailyLimit (used/limit ile), derin araştırma ayrı sayılır", () => {
  const usage = countUsage([...jobs(3), job({ type: "deep" })], ME, NOW);
  assert.deepEqual(evaluateQuota("scan", usage, ME, config), { ok: false, error: "dailyLimit", used: 3, limit: 3 });
  assert.deepEqual(evaluateQuota("deep", usage, ME, config), { ok: false, error: "dailyDeepLimit", used: 1, limit: 1 });
  // Tarama hakkı dolu ama derin hakkı varsa derin açılabilir
  assert.deepEqual(evaluateQuota("deep", countUsage(jobs(3), ME, NOW), ME, config), { ok: true });
  assert.deepEqual(quotaDeniedBody({ error: "dailyLimit", used: 3, limit: 3 }), { error: "dailyLimit", used: 3, limit: 3 });
});

test("failed işler kotadan düşer (kullanıcı da global de); queued/running/partial sayılır", () => {
  const usage = countUsage(
    [...jobs(3, { status: "failed" }), job({ status: "queued" }), job({ status: "running" }), job({ status: "partial" })],
    ME,
    NOW,
  );
  assert.deepEqual(usage, { scan: 3, deep: 0, global: 3 });
  assert.equal(evaluateQuota("scan", countUsage(jobs(5, { status: "failed" }), ME, NOW), ME, config).ok, true);
});

test("muafiyet: SRA_QUOTA_BYPASS_USER_IDS'teki kullanıcı ne kendi ne global sınıra takılır", () => {
  const bypass = quotaConfigFromEnv({ SRA_QUOTA_BYPASS_USER_IDS: `x,${ME}` });
  const usage = countUsage([...jobs(10), ...jobs(30, { user_id: OTHER }), ...jobs(2, { type: "deep" })], ME, NOW);
  assert.deepEqual(evaluateQuota("scan", usage, ME, bypass), { ok: true });
  assert.deepEqual(evaluateQuota("deep", usage, ME, bypass), { ok: true });
  const status = quotaStatus(usage, ME, bypass);
  assert.equal(status.unlimited, true);
  assert.equal(status.systemBusy, false);
  // Listede olmayan kullanıcı yine sınırlı
  assert.equal(evaluateQuota("scan", countUsage(jobs(3, { user_id: OTHER }), OTHER, NOW), OTHER, bypass).ok, false);
});

test("gün sınırı İstanbul saatine göre: 23:59 dünün, 00:00 bugünün işi", () => {
  // Bugün 00:00 İstanbul = 24 Kasım 21:00 UTC
  const yesterday = job({ created_at: "2026-11-24T20:59:59Z" }); // 23:59:59 İstanbul (24 Kasım)
  const midnight = job({ created_at: "2026-11-24T21:00:00Z" }); // 00:00:00 İstanbul (25 Kasım)
  assert.deepEqual(countUsage([yesterday, yesterday, yesterday, midnight], ME, NOW), { scan: 1, deep: 0, global: 1 });
  // UTC'ye göre "bugün" olsa da İstanbul'da dün sayılmaz; 25 Kasım 00:30 İstanbul'da 3 dünkü iş hak düşürmez
  const justAfterMidnight = new Date("2026-11-24T21:30:00Z");
  assert.equal(evaluateQuota("scan", countUsage([yesterday, yesterday, yesterday], ME, justAfterMidnight), ME, config).ok, true);
  // Yenilenme: yarın 00:00 İstanbul = 25 Kasım 21:00 UTC
  assert.equal(quotaView(quotaStatus(countUsage([], ME, NOW), ME, config), NOW).resetsAt, "2026-11-25T21:00:00.000Z");
});

test("global limit: tüm kullanıcılar toplamı 30'a ulaşınca kendi hakkı olan kullanıcı da globalLimit alır", () => {
  const usage = countUsage([...jobs(29, { user_id: OTHER }), job()], ME, NOW);
  assert.equal(usage.global, 30);
  assert.deepEqual(evaluateQuota("scan", usage, ME, config), { ok: false, error: "globalLimit" });
  assert.deepEqual(evaluateQuota("deep", usage, ME, config), { ok: false, error: "globalLimit" });
  assert.equal(quotaStatus(usage, ME, config).systemBusy, true);
  assert.deepEqual(quotaDeniedBody({ error: "globalLimit" }), { error: "globalLimit" });
  // 29'da hâlâ açılabilir; kullanıcının kendi sınırı globalden önce raporlanır
  assert.equal(evaluateQuota("scan", countUsage(jobs(29, { user_id: OTHER }), ME, NOW), ME, config).ok, true);
  const both = countUsage([...jobs(27, { user_id: OTHER }), ...jobs(3)], ME, NOW);
  assert.deepEqual(evaluateQuota("scan", both, ME, config), { ok: false, error: "dailyLimit", used: 3, limit: 3 });
});

test("toplu değerlendirme: kullanıcı sınırı atlanır ama global sınır uygulanır", () => {
  const limits = quotaConfigFromEnv({ SRA_GLOBAL_DAILY_JOB_LIMIT: "10" });
  // Kullanıcı kendi 3 taramasını ve 1 derin araştırmasını bitirmiş
  const mine = [...jobs(3), job({ type: "deep" })];
  const usage = countUsage(mine, ME, NOW);
  assert.equal(evaluateQuota("scan", usage, ME, limits).ok, false);
  assert.deepEqual(evaluateQuota("scan", usage, ME, limits, { userLimits: false }), { ok: true });
  assert.deepEqual(evaluateQuota("deep", usage, ME, limits, { userLimits: false }), { ok: true });

  // Global: 10'da 8 dolu -> 2 iş sığar, 3 sığmaz (hepsi ya da hiçbiri)
  const busy = countUsage([...mine, ...jobs(4, { user_id: OTHER })], ME, NOW);
  assert.equal(busy.global, 8);
  assert.deepEqual(evaluateQuota("scan", busy, ME, limits, { userLimits: false, count: 2 }), { ok: true });
  assert.deepEqual(evaluateQuota("scan", busy, ME, limits, { userLimits: false, count: 3 }), { ok: false, error: "globalLimit" });

  // Global doluysa tek iş de açılmaz (detaylı rapor dahil)
  const full = countUsage([...mine, ...jobs(6, { user_id: OTHER })], ME, NOW);
  assert.deepEqual(evaluateQuota("deep", full, ME, limits, { userLimits: false }), { ok: false, error: "globalLimit" });
  // SRA_QUOTA_BYPASS_USER_IDS değişmedi: hiçbir sınıra takılmaz
  const bypass = quotaConfigFromEnv({ SRA_GLOBAL_DAILY_JOB_LIMIT: "10", SRA_QUOTA_BYPASS_USER_IDS: ME });
  assert.deepEqual(evaluateQuota("scan", full, ME, bypass, { userLimits: false, count: 5 }), { ok: true });
});

test("count: kullanıcı sınırında da aynı anda açılacak işler sayılır", () => {
  const usage = countUsage(jobs(1), ME, NOW);
  assert.deepEqual(evaluateQuota("scan", usage, ME, config, { count: 2 }), { ok: true });
  assert.deepEqual(evaluateQuota("scan", usage, ME, config, { count: 3 }), { ok: false, error: "dailyLimit", used: 1, limit: 3 });
});
