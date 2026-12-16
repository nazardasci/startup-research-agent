import { createClient } from "@supabase/supabase-js";
import { getModel, getTaskModel, runFullReportAgent, runPlanAgent, runPreliminaryAgent, runStrategyAgent, runScanAgent, searchWeb, detectLanguage } from "@sra/agents";
import { IdeaDefinitionSchema } from "@sra/shared";
import { loadWorkerEnv } from "./env.ts";
import { log } from "./log.ts";
import { agentModelDeps } from "./agent-models.ts";
import { runScanJob } from "./scan-job.ts";
import { createSupabaseStore, loadAgentOutputs, round4, type JobRow } from "./store.ts";

// Geliştirme aracı: bir fikrin kopyasını "[Test xx]" başlığıyla aynı kullanıcıya
// açar ve tarama işini bu süreçte çalıştırır (kuyruğa girmez: iş running olarak
// açılır, çalışan worker onu almaz). Sonunda metinlerin dilini özetler.
//
//   npm run scan-once --workspace=@sra/worker -- --title "İkinci El Ders" --lang tr
//
// Anahtar yazdırmaz. Bütçe sınırı normal işteki gibi uygulanır.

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

const title = arg("--title");
const lang = arg("--lang");
if (!title || (lang !== "tr" && lang !== "en")) {
  console.error('Kullanım: --title "<fikir adı>" --lang tr|en');
  process.exit(1);
}

const db = createClient(process.env.SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, {
  auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
});
const store = createSupabaseStore(db);

// Kaynak fikir: başlığa uyan en yeni fikrin son versiyonu
const { data: ideas, error: ideaError } = await db
  .from("ideas")
  .select("id, user_id, title, idea_versions ( version_no, definition )")
  .ilike("title", `%${title}%`)
  .not("title", "ilike", "[Test%")
  .order("created_at", { ascending: false })
  .limit(1);
if (ideaError || !ideas?.length) throw new Error(`"${title}" fikri bulunamadı`);
const source = ideas[0] as { user_id: string; title: string; idea_versions: { version_no: number; definition: unknown }[] };
const latest = [...source.idea_versions].sort((a, b) => b.version_no - a.version_no)[0];
const definition = IdeaDefinitionSchema.parse(latest.definition);

const { data: idea, error: insertError } = await db
  .from("ideas")
  .insert({ user_id: source.user_id, title: `[Test ${lang}] ${source.title}` })
  .select("id")
  .single();
if (insertError || !idea) throw new Error(`Test fikri açılamadı: ${insertError?.message}`);
const { data: version, error: versionError } = await db
  .from("idea_versions")
  .insert({ idea_id: idea.id, version_no: 1, definition, approved_at: new Date().toISOString() })
  .select("id")
  .single();
if (versionError || !version) throw new Error(`Test versiyonu açılamadı: ${versionError?.message}`);
const { data: jobRow, error: jobError } = await db
  .from("jobs")
  .insert({
    idea_version_id: version.id,
    type: "scan",
    status: "running", // kuyruğa girmez
    started_at: new Date().toISOString(),
    budget_usd: 0.25,
    report_language: lang,
  })
  .select("*")
  .single();
if (jobError || !jobRow) throw new Error(`Test işi açılamadı: ${jobError?.message}`);
const job = jobRow as JobRow;
log.info("test taraması başladı", { job: job.id, idea: idea.id, lang });

const { agentModels: _agentModels, ...modelDeps } = agentModelDeps(process.env, log);
const finish = await runScanJob(job, {
  store,
  log,
  runAgent: runScanAgent,
  search: searchWeb,
  ...modelDeps,
  runPreliminary: runPreliminaryAgent,
  runFull: runFullReportAgent,
  runPlan: runPlanAgent,
  runStrategy: runStrategyAgent,
  makeMainModel: (onUsage, onFallback, onRetry) => getModel("main", process.env, onFallback, onUsage, onRetry),
  // Rakam makullük kontrolü: ucuz model (alt ajanlarla aynı)
  makeCheckModel: (onUsage, onFallback) => getTaskModel("plausibility", process.env, { onUsage, onFallback }),
});
await store.finishJob(job.id, finish);

// Dil özeti: ajan bulguları ve ön rapor metinleri
const { outputs } = await loadAgentOutputs(db, job.id);
const agents = Object.fromEntries(
  outputs.map((o) => [o.agent, detectLanguage([...o.findings.map((f) => f.claim), o.score.rationale]).language]),
);
const { data: report } = await db.from("reports").select("score, content").eq("job_id", job.id).maybeSingle();
const content = report?.content as { summary: string; recommendation_rationale: string; pivots: string[]; scores: { rationale: string }[] } | undefined;
console.log(
  JSON.stringify(
    {
      job: job.id,
      idea: idea.id,
      expected: lang,
      status: finish.status,
      spent_usd: round4(finish.spent_usd),
      agents,
      report: content
        ? detectLanguage([content.summary, content.recommendation_rationale, ...content.pivots, ...content.scores.map((s) => s.rationale)])
            .language
        : null,
      score: report?.score ?? null,
      sample: {
        finding: outputs[0]?.findings[0]?.claim ?? null,
        summary: content?.summary.slice(0, 240) ?? null,
        pivot: content?.pivots[0] ?? null,
      },
    },
    null,
    2,
  ),
);
