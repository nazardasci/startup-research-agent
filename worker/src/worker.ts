import { setTimeout as delay } from "node:timers/promises";
import { describeError, shortUserId } from "@sra/agents";
import type { Logger } from "./log.ts";
import { runDeepJob, runScanJob, type ScanJobDeps } from "./scan-job.ts";
import type { JobFinish, JobRow, JobStore } from "./store.ts";

// Ana döngü: 2 sn'de bir claim_next_job(); iş varsa sonuna kadar çalıştırır
// (aynı anda tek iş: Groq'un dakikalık token sınırı nedeniyle), dakikada bir
// 15 dk'dan uzun running kalan işleri failed yapar.

export const POLL_MS = 2_000;
export const STALE_AFTER_MS = 15 * 60_000;
export const SWEEP_EVERY_MS = 60_000;
export const STALE_ERROR = "Zaman aşımı: iş 15 dakikadan uzun sürdü";

/**
 * İşin sahibine göre model fabrikalarını seçer (Claude sadece izinli hesaplar).
 * Sahip okunamazsa sahip yok sayılır (legacy). Seçim loglanır: id'nin ilk 8 karakteri.
 */
export async function depsForJob(job: JobRow, deps: ScanJobDeps): Promise<ScanJobDeps> {
  if (!deps.modelsForOwner) return deps;
  let owner: string | null = null;
  let orgClaudeEnabled = false;
  try {
    owner = (await deps.store.loadJobOwner?.(job)) ?? null;
    // Sahibin kurumu claude_enabled ise Claude (allowed_org)
    if (owner) orgClaudeEnabled = (await deps.store.loadOwnerOrgClaude?.(owner)) ?? false;
  } catch (error) {
    deps.log.error("iş sahibi / kurumu okunamadı; legacy model", error, { job: job.id });
  }
  const selected = deps.modelsForOwner(owner, { orgClaudeEnabled });
  deps.log.info("model sağlayıcı seçildi", {
    job: job.id,
    user: shortUserId(owner),
    provider: selected.provider,
    reason: selected.reason,
  });
  return { ...deps, ...selected.deps };
}

export async function processJob(job: JobRow, baseDeps: ScanJobDeps): Promise<JobFinish> {
  const { store, log } = baseDeps;
  const started = Date.now();
  log.info("iş alındı", { job: job.id, type: job.type });
  let finish: JobFinish;
  try {
    const deps = await depsForJob(job, baseDeps);
    finish =
      job.type === "scan"
        ? await runScanJob(job, deps)
        : job.type === "deep"
          ? await runDeepJob(job, deps)
          : { status: "failed", error: `Bilinmeyen iş tipi: ${String(job.type)}`, spent_usd: Number(job.spent_usd) || 0 };
  } catch (error) {
    log.error("iş beklenmeyen bir hatayla durdu", error, { job: job.id });
    finish = {
      status: "failed",
      error: `Beklenmeyen hata: ${describeError(error).message.slice(0, 200)}`,
      spent_usd: Number(job.spent_usd) || 0,
    };
  }
  try {
    await store.finishJob(job.id, finish);
  } catch (error) {
    // Kapatılamazsa 15 dk kuralı işi sonradan failed yapar
    log.error("iş durumu yazılamadı", error, { job: job.id });
  }
  log.info("iş bitti", {
    job: job.id,
    status: finish.status,
    spent_usd: Math.round(finish.spent_usd * 10_000) / 10_000,
    duration_s: Math.round((Date.now() - started) / 1000),
    error: finish.error ?? undefined,
  });
  return finish;
}

export type LoopOptions = {
  store: JobStore;
  log: Logger;
  handle: (job: JobRow) => Promise<unknown>;
  signal: AbortSignal;
  pollMs?: number;
  staleAfterMs?: number;
  sweepEveryMs?: number;
  /** true: kuyruk boşalınca çık (tek seferlik çalıştırma, npm run worker -- --once). */
  once?: boolean;
  /** Drain modu: kuyruk bu kadar ms boş kalırsa çık. */
  idleExitMs?: number;
  /** Drain modu: bu kadar ms sonra yeni iş alma; elindeki iş bitince çık. */
  maxRuntimeMs?: number;
  now?: () => number;
};

export const DEFAULT_IDLE_EXIT_SECONDS = 60;
export const DEFAULT_MAX_RUNTIME_MINUTES = 25;

function positiveNumber(value: string | undefined, fallback: number): number {
  const n = Number(value?.trim());
  return value?.trim() && Number.isFinite(n) && n > 0 ? n : fallback;
}

/**
 * WORKER_MODE=drain (GitHub Actions): kuyruğu boşaltıp çıkar. Verilmezse {}:
 * sonsuz döngü (laptop). IDLE_EXIT_SECONDS (60), MAX_RUNTIME_MINUTES (25).
 */
export function drainOptions(env: NodeJS.ProcessEnv): Pick<LoopOptions, "idleExitMs" | "maxRuntimeMs"> {
  if (env.WORKER_MODE?.trim() !== "drain") return {};
  return {
    idleExitMs: positiveNumber(env.IDLE_EXIT_SECONDS, DEFAULT_IDLE_EXIT_SECONDS) * 1000,
    maxRuntimeMs: positiveNumber(env.MAX_RUNTIME_MINUTES, DEFAULT_MAX_RUNTIME_MINUTES) * 60_000,
  };
}

/** Döngünün neden bittiği. "unreachable": drain süresi boyunca claim_next_job hep hata verdi. */
export type LoopExit = "stopped" | "once" | "idle" | "max_runtime" | "unreachable";

export async function runLoop(options: LoopOptions): Promise<LoopExit> {
  const { store, log, signal } = options;
  const now = options.now ?? Date.now;
  const pollMs = options.pollMs ?? POLL_MS;
  let lastSweep = -Infinity;
  let lastClaimError = "";
  const startedAt = now();
  // Drain modu: son iş bittiğinden (ya da başlangıçtan) beri geçen boş süre
  let idleSince = startedAt;

  while (!signal.aborted) {
    if (options.maxRuntimeMs !== undefined && now() - startedAt >= options.maxRuntimeMs) {
      log.info("drain: süre sınırı doldu, yeni iş alınmıyor", { max_runtime_s: Math.round(options.maxRuntimeMs / 1000) });
      return "max_runtime";
    }
    if (now() - lastSweep >= (options.sweepEveryMs ?? SWEEP_EVERY_MS)) {
      lastSweep = now();
      try {
        const ids = await store.failStaleJobs(new Date(now() - (options.staleAfterMs ?? STALE_AFTER_MS)), STALE_ERROR);
        if (ids.length) log.warn("takılı işler failed yapıldı", { jobs: ids });
      } catch (error) {
        log.error("takılı iş kontrolü başarısız", error);
      }
    }

    let job: JobRow | null = null;
    try {
      job = await store.claimNextJob();
      lastClaimError = "";
    } catch (error) {
      // Bağlantı koptuğunda her 2 sn'de aynı hatayı yazmayalım
      const message = describeError(error).message;
      if (message !== lastClaimError) log.error("claim_next_job başarısız", error);
      lastClaimError = message;
    }

    if (job) {
      await options.handle(job);
      idleSince = now();
      continue; // sırada başka iş olabilir, beklemeden bak
    }
    if (options.once && !lastClaimError) return "once";
    if (options.idleExitMs !== undefined && now() - idleSince >= options.idleExitMs) {
      if (lastClaimError) {
        log.warn("drain: veritabanına ulaşılamadı, çıkılıyor", { idle_s: Math.round(options.idleExitMs / 1000) });
        return "unreachable";
      }
      log.info("drain: kuyruk boş, çıkılıyor", { idle_s: Math.round(options.idleExitMs / 1000) });
      return "idle";
    }
    await delay(pollMs, undefined, { signal }).catch(() => {});
  }
  return "stopped";
}
