import { createClient } from "@supabase/supabase-js";
import { claudeModelId, describeError, getModel, getTaskModel, resolveLlmProvider, runFullReportAgent, runPlanAgent, runPreliminaryAgent, runStrategyAgent, runScanAgent, searchWeb } from "@sra/agents";
import { loadWorkerEnv } from "./env.ts";
import { log } from "./log.ts";
import { createSupabaseStore } from "./store.ts";
import { drainOptions, POLL_MS, processJob, runLoop } from "./worker.ts";
import { type ScanJobDeps } from "./scan-job.ts";
import { agentModelDeps } from "./agent-models.ts";

// Worker'ı başlatır:  npm run worker   (kök dizinden)
//                   npm run worker -- --once   (kuyruktaki işleri bitirip çıkar)
//                   WORKER_MODE=drain npm run worker   (GitHub Actions: kuyruk IDLE_EXIT_SECONDS
//                   boş kalınca ya da MAX_RUNTIME_MINUTES dolunca çıkar; bkz. docs/deploy-worker.md)
// Ctrl+C: yeni iş almayı bırakır, çalışan işi bitirip çıkar. İkinci Ctrl+C hemen çıkar.

try {
  loadWorkerEnv();
} catch (error) {
  console.error((error as Error).message);
  process.exit(1);
}

const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});
const store = createSupabaseStore(db);

const agenticAgents = new Set(
  (process.env.SRA_AGENTIC_AGENTS ?? "market,competitors,grants,patents")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
);

const { agentModels, ...modelDeps } = agentModelDeps(process.env, log);

const deps: ScanJobDeps = {
  store,
  ...modelDeps,
  log,
  runAgent: (input, agentDeps) => runScanAgent(input, {
      ...agentDeps,
      agentic: agenticAgents.has(input.agent),
      onSearch:
        process.env.SRA_LOG_QUERIES === "1"
          ? (agent, query, results) => log.info("arama sorgusu (hata ayiklama)", { agent, query, results })
          : undefined,
      // Sadece ajan adı + mesaj; describeError anahtarları metinden siler
      onAgenticError: (agent, error) =>
        log.warn("agentic arama hatası, toplanan kaynaklarla devam", { agent, error: describeError(error).message }),
    }),
  search: searchWeb,
  runPreliminary: runPreliminaryAgent,
  runFull: runFullReportAgent,
  runPlan: runPlanAgent,
  runStrategy: runStrategyAgent,
  makeMainModel: (onUsage, onFallback, onRetry) => getModel("main", process.env, onFallback, onUsage, onRetry),
  // Rakam makullük kontrolü: ucuz model (alt ajanlarla aynı)
  makeCheckModel: (onUsage, onFallback) => getTaskModel("plausibility", process.env, { onUsage, onFallback }),
};

const controller = new AbortController();
let stopping = false;
for (const event of ["SIGINT", "SIGTERM"] as const) {
  process.on(event, () => {
    if (stopping) process.exit(1);
    stopping = true;
    log.info("durduruluyor: çalışan iş varsa bitince çıkılacak (hemen çıkmak için tekrar Ctrl+C)");
    controller.abort();
  });
}

const once = process.argv.includes("--once");
const drain = drainOptions(process.env);
log.info("worker başladı", {
  poll_ms: POLL_MS,
  once,
  scan_concurrency: deps.scanConcurrency,
  agent_models: agentModels ?? "default",
  // Sağlayıcı ve model adları (anahtar yazılmaz); anahtar yoksa resolveLlmProvider bir kez uyarır
  llm_provider: resolveLlmProvider(process.env),
  claude_models:
    resolveLlmProvider(process.env) === "anthropic"
      ? { fast: claudeModelId("fast", process.env), main: claudeModelId("main", process.env) }
      : undefined,
  mode: drain.idleExitMs !== undefined ? "drain" : "loop",
  idle_exit_s: drain.idleExitMs !== undefined ? drain.idleExitMs / 1000 : undefined,
  max_runtime_min: drain.maxRuntimeMs !== undefined ? drain.maxRuntimeMs / 60_000 : undefined,
});
const exit = await runLoop({ store, log, signal: controller.signal, once, ...drain, handle: (job) => processJob(job, deps) });
log.info("worker durdu", { reason: exit });
// Drain modunda veritabanına hiç ulaşılamadıysa Actions çalıştırması kırmızı görünsün
if (exit === "unreachable") process.exitCode = 1;
