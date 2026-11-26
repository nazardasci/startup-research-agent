import { test } from "node:test";
import assert from "node:assert/strict";
import { dispatchWorkerWorkflow } from "./worker-dispatch.ts";

// fetch sahte; ağ yok. Token değeri ÖRNEKTİR.

function fakeFetch(status = 204) {
  const calls: { url: string; init: RequestInit }[] = [];
  const impl = (async (url: string | URL | Request, init?: RequestInit) => {
    calls.push({ url: String(url), init: init ?? {} });
    return new Response(status === 204 ? null : "Not Found", { status });
  }) as typeof fetch;
  return { calls, impl };
}

test("tetikleyici: env yoksa (yerel geliştirme) fetch çağrılmaz", async () => {
  const { calls, impl } = fakeFetch();
  assert.equal(await dispatchWorkerWorkflow({}, impl), "skipped");
  assert.equal(await dispatchWorkerWorkflow({ GITHUB_WORKER_TOKEN: "ornek-token" }, impl), "skipped");
  assert.equal(await dispatchWorkerWorkflow({ GITHUB_REPO: "sahip/repo", GITHUB_WORKER_TOKEN: "  " }, impl), "skipped");
  assert.equal(calls.length, 0);
});

test("tetikleyici: env varsa doğru URL, başlıklar ve body ile workflow_dispatch", async () => {
  const { calls, impl } = fakeFetch();
  const env = { GITHUB_WORKER_TOKEN: "ornek-token", GITHUB_REPO: "nazardasci/startup-research-agent" };
  assert.equal(await dispatchWorkerWorkflow(env, impl), "dispatched");
  assert.equal(calls.length, 1);
  const [{ url, init }] = calls;
  assert.equal(url, "https://api.github.com/repos/nazardasci/startup-research-agent/actions/workflows/worker.yml/dispatches");
  assert.equal(init.method, "POST");
  assert.deepEqual(JSON.parse(String(init.body)), { ref: "main" });
  const headers = init.headers as Record<string, string>;
  assert.equal(headers.Authorization, "Bearer ornek-token");
  assert.equal(headers.Accept, "application/vnd.github+json");
});

test("tetikleyici: GitHub hata verirse hata fırlatır (mesajda token yok)", async () => {
  const { impl } = fakeFetch(404);
  await assert.rejects(
    dispatchWorkerWorkflow({ GITHUB_WORKER_TOKEN: "ornek-token", GITHUB_REPO: "sahip/repo" }, impl),
    (error: Error) => /HTTP 404/.test(error.message) && !error.message.includes("ornek-token"),
  );
  await assert.rejects(dispatchWorkerWorkflow({ GITHUB_WORKER_TOKEN: "ornek-token", GITHUB_REPO: "x/../y" }, impl));
});
