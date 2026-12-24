import { createClient } from "@supabase/supabase-js";
import { claudeModelId, claudeUserIds, describeError, getModel, getTaskModel, selectLlmForUser, type ModelEnv, runFullReportAgent, runPlanAgent, runPreliminaryAgent, runStrategyAgent, runScanAgent, searchWeb } from "@sra/agents";
import { loadWorkerEnv } from "./env.ts";
import { log } from "./log.ts";
import { createSupabaseStore } from "./store.ts";
import { drainOptions, POLL_MS, processJob, runLoop } from "./worker.ts";
import { leadAgentFromEnv, type OwnerModels, type ScanJobDeps } from "./scan-job.ts";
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

// İşin sahibine göre model fabrikaları: Claude sadece SRA_CLAUDE_USER_IDS'teki hesaplar ve
// claude_enabled kurumların üyeleri için (selectLlmForUser), diğerleri legacy zincir.
function modelDepsFor(env: ModelEnv): OwnerModels["deps"] {
  return {
    makeModel: agentModelDeps(env as NodeJS.ProcessEnv, log).makeModel,
    makeMainModel: (onUsage, onFallback, onRetry) => getModel("main", env, onFallback, onUsage, onRetry),
    // Rakam makullük kontrolü: ucuz model (alt ajanlarla aynı)
    makeCheckModel: (onUsage, onFallback) => getTaskModel("plausibility", env, { onUsage, onFallback }),
    // Lead ajanı (SRA_LEAD_AGENT=1): FAST rol, işin sahibine göre
    makeLeadModel: (onUsage, onFallback) => getTaskModel("lead", env, { onUsage, onFallback }),
  };
}

const deps: ScanJobDeps = {
  store,
  ...modelDeps,
  log,
  leadAgent: leadAgentFromEnv(process.env),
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
  // Varsayılan (sahip bilinmezse): legacy
  ...modelDepsFor(selectLlmForUser(null, process.env).env),
  modelsForOwner: (ownerId, context) => {
    const selected = selectLlmForUser(ownerId, process.env, context);
    return { provider: selected.provider, reason: selected.reason, deps: modelDepsFor(selected.env) };
  },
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
  lead_agent: deps.leadAgent,
  agent_models: agentModels ?? "default",
  // Sağlayıcı ayarı ve izinli hesap SAYISI (id'ler ve anahtar yazılmaz); seçim iş başına loglanır
  llm_provider_setting: process.env.SRA_LLM_PROVIDER?.trim() || "legacy",
  claude_users: claudeUserIds(process.env).size,
  claude_models: { fast: claudeModelId("fast", process.env), main: claudeModelId("main", process.env) },
  mode: drain.idleExitMs !== undefined ? "drain" : "loop",
  idle_exit_s: drain.idleExitMs !== undefined ? drain.idleExitMs / 1000 : undefined,
  max_runtime_min: drain.maxRuntimeMs !== undefined ? drain.maxRuntimeMs / 60_000 : undefined,
});
const exit = await runLoop({ store, log, signal: controller.signal, once, ...drain, handle: (job) => processJob(job, deps) });
log.info("worker durdu", { reason: exit });
// Drain modunda veritabanına hiç ulaşılamadıysa Actions çalıştırması kırmızı görünsün
if (exit === "unreachable") process.exitCode = 1;
