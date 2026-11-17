import { setTimeout as delay } from "node:timers/promises";
import { describeError } from "@sra/agents";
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

export async function processJob(job: JobRow, deps: ScanJobDeps): Promise<JobFinish> {
  const { store, log } = deps;
  const started = Date.now();
  log.info("iş alındı", { job: job.id, type: job.type });
  let finish: JobFinish;
  try {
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
  now?: () => number;
};

export async function runLoop(options: LoopOptions): Promise<void> {
  const { store, log, signal } = options;
  const now = options.now ?? Date.now;
  const pollMs = options.pollMs ?? POLL_MS;
  let lastSweep = -Infinity;
  let lastClaimError = "";

  while (!signal.aborted) {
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
      continue; // sırada başka iş olabilir, beklemeden bak
    }
    if (options.once && !lastClaimError) return;
    await delay(pollMs, undefined, { signal }).catch(() => {});
  }
}
