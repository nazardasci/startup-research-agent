// GitHub Actions worker'ını (.github/workflows/worker.yml) workflow_dispatch ile
// uyandırır. Saf modül: env ve fetch dışarıdan verilir (testler ağsız çalışır).
// Sadece sunucudan, trigger-worker.ts üzerinden çağrılır; token asla loglanmaz.

export const WORKER_WORKFLOW_FILE = "worker.yml";
export const WORKER_REF = "main";

type Env = Record<string, string | undefined>;

export type DispatchResult = "skipped" | "dispatched";

/** GITHUB_WORKER_TOKEN ve GITHUB_REPO yoksa (yerel geliştirme) hiçbir şey yapmaz. */
export async function dispatchWorkerWorkflow(env: Env, fetchImpl: typeof fetch = fetch): Promise<DispatchResult> {
  const token = env.GITHUB_WORKER_TOKEN?.trim();
  const repo = env.GITHUB_REPO?.trim();
  if (!token || !repo) return "skipped";
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error("GITHUB_REPO 'sahip/repo' biçiminde olmalı");

  const response = await fetchImpl(
    `https://api.github.com/repos/${repo}/actions/workflows/${WORKER_WORKFLOW_FILE}/dispatches`,
    {
      method: "POST",
      headers: {
        Accept: "application/vnd.github+json",
        Authorization: `Bearer ${token}`,
        "X-GitHub-Api-Version": "2022-11-28",
        "Content-Type": "application/json",
        "User-Agent": "sra-web",
      },
      body: JSON.stringify({ ref: WORKER_REF }),
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!response.ok) {
    // Yanıt gövdesi GitHub'ın hata mesajıdır (token içermez); kısaltılarak loglanır
    const text = (await response.text().catch(() => "")).slice(0, 200);
    throw new Error(`GitHub workflow_dispatch başarısız: HTTP ${response.status} ${text}`);
  }
  return "dispatched";
}
