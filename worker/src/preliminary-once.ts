import { createClient } from "@supabase/supabase-js";
import { getModel, getTaskModel, runPreliminaryAgent } from "@sra/agents";
import { IdeaDefinitionSchema } from "@sra/shared";
import { loadWorkerEnv } from "./env.ts";
import { log } from "./log.ts";
import { runPreliminaryStep } from "./scan-job.ts";
import { createSupabaseStore, loadAgentOutputs, pickReportLanguage, round4, type JobRow } from "./store.ts";

// Bitmiş bir tarama işi için ön raporu bir kez üretir (ana ajan bu işten sonra
// eklendiği için raporu olmayan eski işler). Ajanlar yeniden çalışmaz; kayıtlı
// agent_runs çıktıları kullanılır. Harcama işin spent_usd'sine eklenir.
//
//   npm run preliminary --workspace=@sra/worker -- --job <job_id>
//   npm run preliminary --workspace=@sra/worker -- --title "İkinci El Ders Kitabı"
//   --force: işin ön raporu varsa yeniden üretir
//   --lang tr|en: rapor dili (varsayılan: işin dili, yoksa profil)
//
// Anahtar yazdırmaz; sonunda raporun kısa özetini yazar.

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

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

async function findJob(): Promise<JobRow> {
  const jobId = arg("--job");
  if (jobId) {
    const { data, error } = await db.from("jobs").select("*").eq("id", jobId).maybeSingle();
    if (error || !data) throw new Error(`İş bulunamadı: ${jobId}`);
    return data as JobRow;
  }
  const title = arg("--title");
  if (!title) throw new Error("--job <id> ya da --title <fikir adı> verin");
  // Başlığa uyan en yeni fikrin son versiyonundaki son bitmiş tarama işi
  const { data, error } = await db
    .from("jobs")
    .select("*, idea_versions!inner ( version_no, ideas!inner ( title ) )")
    .eq("type", "scan")
    .in("status", ["done", "partial"])
    .ilike("idea_versions.ideas.title", `%${title}%`)
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) throw new Error(`İş aranamadı: ${error.message}`);
  if (!data?.length) throw new Error(`"${title}" için bitmiş tarama işi bulunamadı`);
  return data[0] as JobRow;
}

const job = await findJob();
const { count } = await db
  .from("reports")
  .select("id", { count: "exact", head: true })
  .eq("job_id", job.id)
  .eq("kind", "preliminary");
if (count && !process.argv.includes("--force")) {
  console.error(`Bu işin ön raporu zaten var (job ${job.id}). Yeniden üretmek için --force.`);
  process.exit(1);
}

const context = await store.loadJobContext(job);
const definition = IdeaDefinitionSchema.parse(context.definition);
const { outputs, missing } = await loadAgentOutputs(db, job.id);
const lang = arg("--lang");
const locale = pickReportLanguage(lang, context.locale);
const spent = Number(job.spent_usd) || 0;
log.info("ön rapor üretiliyor", { job: job.id, outputs: outputs.length, missing, locale });

const step = await runPreliminaryStep(
  {
    job,
    definition,
    locale,
    region: context.region,
    outputs,
    missing,
    budget: Number(job.budget_usd),
    spent,
  },
  {
    store,
    log,
    runPreliminary: runPreliminaryAgent,
    makeMainModel: (onUsage, onFallback, onRetry) => getModel("main", process.env, onFallback, onUsage, onRetry),
    makeCheckModel: (onUsage, onFallback) => getTaskModel("plausibility", process.env, { onUsage, onFallback }),
  },
);
await store.updateSpent(job.id, spent + step.cost_usd);

if (!step.result) {
  console.error("Ön rapor üretilemedi (ayrıntı yukarıdaki logda).");
  process.exit(1);
}

const { report, score } = step.result;
console.log(
  JSON.stringify(
    {
      job: job.id,
      score: score.score,
      band: score.band,
      criteria: Object.fromEntries(report.scores.map((s) => [s.criterion, s.value])),
      recommendation: report.recommendation,
      flags: report.flags,
      competitors: report.competitors.map((c) => c.name),
      summary: report.summary,
      recommendation_rationale: report.recommendation_rationale,
      pivots: report.pivots,
      notes: report.errors,
      cost_usd: round4(step.cost_usd),
      job_spent_usd: round4(spent + step.cost_usd),
    },
    null,
    2,
  ),
);
