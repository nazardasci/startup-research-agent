import { test } from "node:test";
import assert from "node:assert/strict";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createBatchIdeaRecord, isTransientDbError, safeDetails, type BatchIdeaRecord } from "./record.ts";

// Sahte service role istemcisi: her işlem sıradaki yanıtı döner, çağrıları kaydeder (ÖRNEK veri)
type Reply = { error: { code?: string; message: string; details?: string } | null; status: number } | "throw";
function fakeAdmin(replies: Record<string, Reply[]>) {
  const calls: string[] = [];
  const rows: Record<string, unknown>[] = [];
  const next = (key: string) => {
    calls.push(key);
    const reply = replies[key]?.shift() ?? { error: null, status: 201 };
    return reply === "throw" ? Promise.reject(new TypeError("fetch failed")) : Promise.resolve(reply);
  };
  const client = {
    from: (table: string) => ({
      insert: (row: Record<string, unknown>) => {
        rows.push({ table, ...row });
        return next(`${table}.insert`);
      },
      delete: () => ({ eq: () => next(`${table}.delete`) }),
    }),
  } as unknown as SupabaseClient;
  return { client, calls, rows };
}

const record: BatchIdeaRecord = {
  userId: "00000000-0000-4000-8000-000000000001",
  batchId: "00000000-0000-4000-8000-000000000002",
  title: "ÖRNEK fikir",
  prescreen: { score: 50 },
  fileName: "ornek.docx",
  definition: { title: "ÖRNEK fikir" },
};
const ID = "00000000-0000-4000-8000-0000000000aa";
const quiet = () => {
  const logs: { label: string; data: Record<string, unknown> }[] = [];
  return { logs, deps: { newId: () => ID, sleep: async () => {}, log: (label: string, data: Record<string, unknown>) => void logs.push({ label, data }) } };
};

test("kayıt: tek insert (user_id, batch_id, ön eleme, kaynak) + versiyon 1; id baştan üretilir", async () => {
  const admin = fakeAdmin({});
  const { deps, logs } = quiet();
  const result = await createBatchIdeaRecord(admin.client, record, deps);
  assert.deepEqual(result, { ok: true, ideaId: ID, attempts: 1 });
  assert.deepEqual(admin.calls, ["ideas.insert", "idea_versions.insert"]);
  assert.deepEqual(admin.rows[0], {
    table: "ideas",
    id: ID,
    user_id: record.userId,
    title: "ÖRNEK fikir",
    batch_id: record.batchId,
    prescreen: { score: 50 },
    source: "document",
    source_file_name: "ornek.docx",
  });
  assert.deepEqual(admin.rows[1], { table: "idea_versions", idea_id: ID, version_no: 1, definition: { title: "ÖRNEK fikir" } });
  assert.equal(logs.length, 0);
});

test("kayıt: geçici hata (503) bir kez yeniden denenir ve loglanır", async () => {
  const admin = fakeAdmin({ "ideas.insert": [{ error: { code: "PGRST002", message: "Could not query the database" }, status: 503 }] });
  const { deps, logs } = quiet();
  const result = await createBatchIdeaRecord(admin.client, record, deps);
  assert.deepEqual(result, { ok: true, ideaId: ID, attempts: 2 });
  assert.deepEqual(admin.calls, ["ideas.insert", "ideas.insert", "idea_versions.insert"]);
  assert.equal(logs.length, 1);
  assert.match(logs[0].label, /yeniden deneniyor/);
  assert.equal(logs[0].data.step, "idea");
  assert.equal(logs[0].data.status, 503);
  assert.equal(logs[0].data.code, "PGRST002");
  assert.equal(logs[0].data.ideaId, ID);
});

test("kayıt: ağ hatasında ilk insert aslında yazılmışsa 23505 = kayıt var (çift kayıt yok)", async () => {
  const admin = fakeAdmin({
    "ideas.insert": ["throw", { error: { code: "23505", message: "duplicate key value violates unique constraint" }, status: 409 }],
  });
  const { deps } = quiet();
  const result = await createBatchIdeaRecord(admin.client, record, deps);
  assert.deepEqual(result, { ok: true, ideaId: ID, attempts: 2 });
  assert.deepEqual(admin.calls, ["ideas.insert", "ideas.insert", "idea_versions.insert"]);
});

test("kayıt: versiyonda geçici hata -> sadece versiyon yeniden denenir", async () => {
  const admin = fakeAdmin({ "idea_versions.insert": [{ error: { code: "57014", message: "canceling statement due to statement timeout" }, status: 500 }] });
  const { deps } = quiet();
  const result = await createBatchIdeaRecord(admin.client, record, deps);
  assert.equal(result.ok, true);
  assert.deepEqual(admin.calls, ["ideas.insert", "idea_versions.insert", "idea_versions.insert"]);
});

test("kayıt: kalıcı hata yeniden denenmez; fikir silinir; ayrıntı loglanır, satır içeriği loglanmaz", async () => {
  const admin = fakeAdmin({
    "idea_versions.insert": [
      { error: { code: "23514", message: "new row violates check constraint", details: "Failing row contains (ÖRNEK gizli metin)" }, status: 400 },
    ],
  });
  const { deps, logs } = quiet();
  const result = await createBatchIdeaRecord(admin.client, record, deps);
  assert.equal(result.ok, false);
  assert.deepEqual(admin.calls, ["ideas.insert", "idea_versions.insert", "ideas.delete"]);
  assert.equal(logs.length, 1);
  assert.match(logs[0].label, /kayıt oluşturulamadı/);
  assert.equal(logs[0].data.step, "version");
  assert.equal(logs[0].data.code, "23514");
  assert.equal(logs[0].data.transient, false);
  assert.doesNotMatch(JSON.stringify(logs), /gizli metin|ÖRNEK fikir|ornek\.docx/);
});

test("kayıt: iki deneme de geçici hata -> başarısız, yanıtı kaybolmuş olabilecek fikir silinir", async () => {
  const admin = fakeAdmin({ "ideas.insert": ["throw", "throw"] });
  const { deps, logs } = quiet();
  const result = await createBatchIdeaRecord(admin.client, record, deps);
  assert.equal(result.ok, false);
  if (!result.ok) assert.equal(result.failure.attempt, 2);
  assert.deepEqual(admin.calls, ["ideas.insert", "ideas.insert", "ideas.delete"]);
  assert.deepEqual(logs.map((l) => l.label), ["[batch-documents] kayıt hatası, yeniden deneniyor", "[batch-documents] kayıt oluşturulamadı"]);
  assert.equal(logs[1].data.message, "TypeError: fetch failed");
});

test("kayıt: ilk denemede kalıcı hata ise silme çağrısı da yok", async () => {
  const admin = fakeAdmin({ "ideas.insert": [{ error: { code: "42501", message: "permission denied" }, status: 403 }] });
  const { deps } = quiet();
  const result = await createBatchIdeaRecord(admin.client, record, deps);
  assert.equal(result.ok, false);
  assert.deepEqual(admin.calls, ["ideas.insert"]);
});

test("geçici hata sınıflaması", () => {
  assert.equal(isTransientDbError(503, null, "Service Unavailable"), true);
  assert.equal(isTransientDbError(null, null, "TypeError: fetch failed"), true);
  assert.equal(isTransientDbError(0, null, "socket hang up"), true);
  assert.equal(isTransientDbError(500, "40P01", "deadlock detected"), true);
  assert.equal(isTransientDbError(503, "PGRST003", "Timed out acquiring connection"), true);
  assert.equal(isTransientDbError(400, "23514", "check constraint"), false);
  assert.equal(isTransientDbError(409, "23505", "duplicate key"), false);
  assert.equal(isTransientDbError(401, "PGRST301", "JWT expired"), false);
  assert.equal(safeDetails("Failing row contains (a, b)"), "Failing row contains (…)");
  assert.equal(safeDetails(null), null);
});
