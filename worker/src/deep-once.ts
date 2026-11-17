import { createClient } from "@supabase/supabase-js";
import { getModel, runFullReportAgent, runPreliminaryAgent, runScanAgent, searchWeb } from "@sra/agents";
import { FullReportSchema } from "@sra/shared";
import { loadWorkerEnv } from "./env.ts";
import { log } from "./log.ts";
import { runDeepJob } from "./scan-job.ts";
import { createSupabaseStore, round4, type JobRow } from "./store.ts";

// Geliştirme aracı: bir ön rapor için "Kabul et"i taklit eder (karar + fikir
// accepted + deep işi) ve derin araştırmayı bu süreçte çalıştırır (iş running
// açılır, çalışan worker onu almaz). Sonunda raporun özetini yazar.
//
//   npm run deep-once --workspace=@sra/worker -- --score 53
//   npm run deep-once --workspace=@sra/worker -- --report <report_id>
//
// Anahtar yazdırmaz. Bütçe sınırı normal işteki gibi uygulanır (1 USD).

const DEEP_BUDGET_USD = 1;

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

// Ön rapor: id ile ya da puanla (en yenisi)
let query = db
  .from("reports")
  .select("id, score, idea_version_id, job_id, idea_versions ( idea_id ), jobs ( report_language )")
  .eq("kind", "preliminary")
  .order("created_at", { ascending: false })
  .limit(1);
const reportId = arg("--report");
const score = arg("--score");
if (reportId) query = query.eq("id", reportId);
else if (score) query = query.eq("score", Number(score));
else {
  console.error("Kullanım: --report <id> ya da --score <puan>");
  process.exit(1);
}
const { data: rows, error } = await query;
if (error || !rows?.length) throw new Error(`Ön rapor bulunamadı: ${error?.message ?? "eşleşme yok"}`);
const preliminary = rows[0] as unknown as {
  id: string;
  idea_version_id: string;
  idea_versions: { idea_id: string };
  jobs: { report_language: string | null } | null;
};
const ideaId = preliminary.idea_versions.idea_id;
const language = preliminary.jobs?.report_language === "en" ? "en" : "tr";

// Kabul et: karar (raporun kararı yoksa) + fikir accepted
const { data: decided } = await db.from("decisions").select("id").eq("report_id", preliminary.id).maybeSingle();
if (!decided) {
  const { error: decisionError } = await db
    .from("decisions")
    .insert({ idea_id: ideaId, report_id: preliminary.id, choice: "accept" });
  if (decisionError) throw new Error(`Karar yazılamadı: ${decisionError.message}`);
}
await db.from("ideas").update({ status: "accepted" }).eq("id", ideaId);

const { data: jobRow, error: jobError } = await db
  .from("jobs")
  .insert({
    idea_version_id: preliminary.idea_version_id,
    type: "deep",
    status: "running", // kuyruğa girmez
    started_at: new Date().toISOString(),
    budget_usd: DEEP_BUDGET_USD,
    report_language: language,
  })
  .select("*")
  .single();
if (jobError || !jobRow) throw new Error(`Deep işi açılamadı: ${jobError?.message}`);
const job = jobRow as JobRow;
log.info("derin araştırma başladı", { job: job.id, idea: ideaId, language });

const started = Date.now();
const finish = await runDeepJob(job, {
  store,
  log,
  runAgent: runScanAgent,
  search: searchWeb,
  makeModel: (onUsage, onFallback) => getModel("fast", process.env, onFallback, onUsage),
  runPreliminary: runPreliminaryAgent,
  makeMainModel: (onUsage, onFallback) => getModel("main", process.env, onFallback, onUsage),
  runFull: runFullReportAgent,
});
await store.finishJob(job.id, finish);
const seconds = Math.round((Date.now() - started) / 1000);

const { data: report } = await db.from("reports").select("id, score, content").eq("job_id", job.id).eq("kind", "full").maybeSingle();
const parsed = report ? FullReportSchema.safeParse(report.content) : null;
const content = parsed?.success ? parsed.data : null;
const { data: runs } = await db.from("agent_runs").select("agent, status, duration_s").eq("job_id", job.id);

console.log(
  JSON.stringify(
    {
      job: job.id,
      idea: ideaId,
      report: report?.id ?? null,
      language,
      status: finish.status,
      error: finish.error,
      duration_s: seconds,
      spent_usd: round4(finish.spent_usd),
      agents: runs?.map((r) => `${r.agent}:${r.status}:${r.duration_s}s`),
      score: report?.score ?? null,
      sections: content?.sections.length ?? null,
      sections_with_text: content?.sections.filter((s) => s.paragraphs.length > 0).length ?? null,
      sentences: content?.source_check.sentences ?? null,
      competitors: content?.competitors.length ?? null,
      grants: content?.grants.length ?? null,
      patents: content?.patents.length ?? null,
      sources: content?.sources.length ?? null,
      flagged: content?.source_check ?? null,
      notes: content?.errors ?? null,
    },
    null,
    2,
  ),
);
