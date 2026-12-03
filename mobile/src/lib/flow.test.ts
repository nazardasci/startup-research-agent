/// <reference types="node" />
import { test } from "node:test";
import assert from "node:assert/strict";
import type { IdeaDefinition } from "@sra/shared";
import { definitionFromForm, formValues } from "./definition-form.ts";
import { getJson, postJson, quotaParams, type Fetch } from "./http.ts";
import { ideaStatus, type IdeaRow } from "./idea-status.ts";

// Fikir akışının saf parçaları. Örnek veriler ve token'lar SAHTEDİR.

type Call = { url: string; init: RequestInit };

function fakeFetch(status: number, body: unknown, calls: Call[] = []): Fetch {
  return (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return new Response(body === undefined ? "not json" : JSON.stringify(body), { status });
  }) as unknown as Fetch;
}

test("API: Bearer token ve JSON gövde gönderilir", async () => {
  const calls: Call[] = [];
  const result = await postJson(fakeFetch(200, { status: "rejected", reason: "örnek" }, calls), "http://x/api/ideas/define", "tok.en", { a: 1 }, "defineFailed");
  assert.deepEqual(result, { ok: true, data: { status: "rejected", reason: "örnek" } });
  assert.equal(calls[0].url, "http://x/api/ideas/define");
  assert.equal(calls[0].init.method, "POST");
  assert.equal((calls[0].init.headers as Record<string, string>).authorization, "Bearer tok.en");
  assert.equal(calls[0].init.body, JSON.stringify({ a: 1 }));
});

test("API: oturum yoksa istek gönderilmez", async () => {
  const calls: Call[] = [];
  assert.deepEqual(await postJson(fakeFetch(200, {}, calls), "http://x", null, {}, "createFailed"), { ok: false, code: "unauthorized" });
  assert.equal(calls.length, 0);
});

test("API: günlük limit kodu ve sınırı aynen gelir", async () => {
  const result = await postJson(fakeFetch(429, { error: "dailyLimit", limit: 3 }), "http://x", "t", {}, "createFailed");
  assert.deepEqual(result, { ok: false, code: "dailyLimit", limit: 3 });
});

test("API: bilinmeyen hata ya da JSON olmayan yanıt -> varsayılan kod; ağ hatası -> unreachable", async () => {
  assert.deepEqual(await postJson(fakeFetch(500, { error: "boom" }), "http://x", "t", {}, "createFailed"), { ok: false, code: "createFailed" });
  assert.deepEqual(await postJson(fakeFetch(502, undefined), "http://x", "t", {}, "defineFailed"), { ok: false, code: "defineFailed" });
  const offline = (async () => {
    throw new TypeError("Network request failed");
  }) as unknown as Fetch;
  assert.deepEqual(await postJson(offline, "http://x", "t", {}, "defineFailed"), { ok: false, code: "unreachable" });
});

const job = (status: string, created_at = "2026-11-25T10:00:00Z") => ({ status, type: "scan", created_at });
const idea = (status: string, versions: IdeaRow["idea_versions"]): IdeaRow => ({
  id: "i1",
  title: "Örnek",
  status,
  created_at: "2026-11-25T09:00:00Z",
  idea_versions: versions,
});

test("fikir durumu: karar önce, sonra son sürümün son işi", () => {
  assert.equal(ideaStatus(idea("accepted", [])), "accepted");
  assert.equal(ideaStatus(idea("rejected", [])), "rejected");
  assert.equal(ideaStatus(idea("draft", [])), "queued");
  assert.equal(ideaStatus(idea("draft", [{ version_no: 1, jobs: [job("queued")], reports: [] }])), "queued");
  assert.equal(ideaStatus(idea("draft", [{ version_no: 1, jobs: [job("running")], reports: [] }])), "scanning");
  assert.equal(ideaStatus(idea("draft", [{ version_no: 1, jobs: [job("failed")], reports: [] }])), "failed");
  assert.equal(ideaStatus(idea("draft", [{ version_no: 1, jobs: [job("done")], reports: [{ kind: "preliminary" }] }])), "reportReady");
  assert.equal(ideaStatus(idea("draft", [{ version_no: 1, jobs: [job("partial")], reports: [] }])), "noReport");
  // v2 taranıyor: v1'in hazır raporu durumu belirlemez
  assert.equal(
    ideaStatus(
      idea("draft", [
        { version_no: 1, jobs: [job("done")], reports: [{ kind: "preliminary" }] },
        { version_no: 2, jobs: [job("running")], reports: [] },
      ]),
    ),
    "scanning",
  );
  // Aynı sürümde en yeni iş (yeniden tarama)
  assert.equal(
    ideaStatus(idea("draft", [{ version_no: 1, jobs: [job("failed", "2026-11-25T10:00:00Z"), job("queued", "2026-11-25T11:00:00Z")], reports: [] }])),
    "queued",
  );
});

const definition: IdeaDefinition = {
  title: "Örnek fikir",
  problem: "Örnek problem",
  target_customer: "Örnek müşteri",
  solution: "Örnek çözüm",
  value_proposition: "Örnek değer",
  sector: "Örnek sektör",
  geography: "Türkiye",
  revenue_model: "Abonelik",
  stage: "idea",
  keywords_tr: ["örnek", "deneme"],
  keywords_en: ["sample"],
};

test("tanım formu: değişmeden geri dönüşür; boş isteğe bağlı alan gönderilmez", () => {
  const parsed = definitionFromForm(formValues(definition));
  assert.ok(parsed.success);
  assert.deepEqual(parsed.data, definition);
  const edited = definitionFromForm({ ...formValues(definition), keywords_en: "a, b ,, c", assumptions: "x\n\ny ", technology: "  " });
  assert.ok(edited.success);
  assert.deepEqual(edited.data.keywords_en, ["a", "b", "c"]);
  assert.deepEqual(edited.data.assumptions, ["x", "y"]);
  assert.equal("technology" in edited.data, false);
});

test("tanım formu: zorunlu alan boşsa ya da anahtar kelime yoksa geçersiz", () => {
  assert.equal(definitionFromForm({ ...formValues(definition), problem: " " }).success, false);
  assert.equal(definitionFromForm({ ...formValues(definition), keywords_tr: " , " }).success, false);
});

test("kota hatası: used ve limit birlikte döner; globalLimit kodu tanınır", async () => {
  assert.deepEqual(await postJson(fakeFetch(429, { error: "dailyLimit", used: 3, limit: 3 }), "http://x", "t", {}, "createFailed"), {
    ok: false,
    code: "dailyLimit",
    used: 3,
    limit: 3,
  });
  assert.deepEqual(await postJson(fakeFetch(429, { error: "globalLimit" }), "http://x", "t", {}, "createFailed"), { ok: false, code: "globalLimit" });
  // Eski sunucu sadece limit gönderirse mesaj yine "(3/3)" olur
  assert.deepEqual(quotaParams({ limit: 3 }), { used: 3, limit: 3 });
  assert.deepEqual(quotaParams({ used: 2, limit: 3 }), { used: 2, limit: 3 });
});

test("getJson: Bearer ile okur; token yoksa, hata ya da ağ sorununda null", async () => {
  const quota = { scan: { used: 1, limit: 3, remaining: 2 } };
  let auth: string | null = null;
  const ok = (async (_url: string, init?: RequestInit) => {
    auth = new Headers(init?.headers).get("authorization");
    return new Response(JSON.stringify(quota), { status: 200 });
  }) as typeof fetch;
  assert.deepEqual(await getJson(ok, "http://x/api/quota", "tok"), quota);
  assert.equal(auth, "Bearer tok");
  assert.equal(await getJson(ok, "http://x/api/quota", null), null);
  assert.equal(await getJson(fakeFetch(500, { error: "failed" }), "http://x", "t"), null);
  const down = (async () => {
    throw new TypeError("Network request failed");
  }) as typeof fetch;
  assert.equal(await getJson(down, "http://x", "t"), null);
});
