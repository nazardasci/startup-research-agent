import { test } from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_DAILY_DOC_LIMIT,
  docQuotaConfigFromEnv,
  evaluateDocQuota,
  reserveDocQuota,
  type DocUsageStore,
} from "./doc-quota.ts";

// Belge özeti günlük sınırı. Kullanıcı id'leri ÖRNEK değerlerdir.

test("ayar: SRA_DAILY_DOC_LIMIT, varsayılan 10, geçersiz değerde varsayılan, 0 geçerli", () => {
  assert.equal(DEFAULT_DAILY_DOC_LIMIT, 10);
  assert.equal(docQuotaConfigFromEnv({}).limit, 10);
  assert.equal(docQuotaConfigFromEnv({ SRA_DAILY_DOC_LIMIT: " 4 " }).limit, 4);
  assert.equal(docQuotaConfigFromEnv({ SRA_DAILY_DOC_LIMIT: "-1" }).limit, 10);
  assert.equal(docQuotaConfigFromEnv({ SRA_DAILY_DOC_LIMIT: "abc" }).limit, 10);
  assert.equal(docQuotaConfigFromEnv({ SRA_DAILY_DOC_LIMIT: "0" }).limit, 0);
  assert.deepEqual([...docQuotaConfigFromEnv({ SRA_QUOTA_BYPASS_USER_IDS: "a, b,," }).bypassUserIds], ["a", "b"]);
});

test("sınır: limit dolunca dailyDocLimit (used/limit ile); muaf kullanıcı takılmaz", () => {
  const config = docQuotaConfigFromEnv({ SRA_DAILY_DOC_LIMIT: "2", SRA_QUOTA_BYPASS_USER_IDS: "muaf" });
  assert.deepEqual(evaluateDocQuota(1, "u1", config), { ok: true, bypassed: false });
  assert.deepEqual(evaluateDocQuota(2, "u1", config), { ok: false, error: "dailyDocLimit", used: 2, limit: 2 });
  assert.deepEqual(evaluateDocQuota(50, "muaf", config), { ok: true, bypassed: true });
  // 0: özellik herkese kapalı, muaf hariç
  const off = docQuotaConfigFromEnv({ SRA_DAILY_DOC_LIMIT: "0", SRA_QUOTA_BYPASS_USER_IDS: "muaf" });
  assert.equal(evaluateDocQuota(0, "u1", off).ok, false);
  assert.equal(evaluateDocQuota(0, "muaf", off).ok, true);
});

function memoryStore(initial: number, fail?: "count" | "insert") {
  const rows: string[] = Array.from({ length: initial }, (_, i) => `old-${i}`);
  let next = 0;
  const store: DocUsageStore = {
    countToday: async () => {
      if (fail === "count") throw new Error("db down");
      return rows.length;
    },
    insert: async () => {
      if (fail === "insert") throw new Error("db down");
      const id = `new-${next++}`;
      rows.push(id);
      return id;
    },
    remove: async (id) => {
      rows.splice(rows.indexOf(id), 1);
    },
  };
  return { store, rows };
}

test("ayırma: hak ayrılır, başarısız özette geri verilir; dolunca model çağrılmaz", async () => {
  const config = docQuotaConfigFromEnv({ SRA_DAILY_DOC_LIMIT: "2" });
  const { store, rows } = memoryStore(1);

  const first = await reserveDocQuota(store, "u1", config);
  assert.equal(first.ok, true);
  assert.equal(rows.length, 2);

  const denied = await reserveDocQuota(store, "u1", config);
  assert.deepEqual(denied, { ok: false, error: "dailyDocLimit", used: 2, limit: 2 });

  // Özet başarısız oldu: hak geri verilir, tekrar denenebilir
  if (first.ok) await first.release();
  assert.equal(rows.length, 1);
  assert.equal((await reserveDocQuota(store, "u1", config)).ok, true);
});

test("ayırma: muaf kullanıcı sayılmaz; veritabanı hatasında muaf olmayan için summarizeFailed", async () => {
  const config = docQuotaConfigFromEnv({ SRA_DAILY_DOC_LIMIT: "1", SRA_QUOTA_BYPASS_USER_IDS: "muaf" });
  const { store, rows } = memoryStore(5);
  assert.equal((await reserveDocQuota(store, "muaf", config)).ok, true);
  assert.equal(rows.length, 5);

  // Muaf kullanıcı veritabanı hatasından da etkilenmez (tabloya hiç gidilmez)
  assert.equal((await reserveDocQuota(memoryStore(0, "count").store, "muaf", config)).ok, true);

  const originalError = console.error;
  console.error = () => {};
  try {
    assert.deepEqual(await reserveDocQuota(memoryStore(0, "count").store, "u1", config), { ok: false, error: "summarizeFailed" });
    assert.deepEqual(await reserveDocQuota(memoryStore(0, "insert").store, "u1", config), { ok: false, error: "summarizeFailed" });
  } finally {
    console.error = originalError;
  }
});
