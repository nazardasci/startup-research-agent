import { createClient } from "@supabase/supabase-js";
import { getModel, runFullReportAgent, runPreliminaryAgent, runScanAgent, searchWeb } from "@sra/agents";
import { FullReportSchema, IdeaDefinitionSchema } from "@sra/shared";
import { loadWorkerEnv } from "./env.ts";
import { log } from "./log.ts";
import { runDeepJob, runFullStep, type ScanJobDeps } from "./scan-job.ts";
import { createSupabaseStore, loadAgentOutputs, round4, type JobFinish, type JobRow } from "./store.ts";

// Geliştirme aracı: bir ön rapor için "Kabul et"i taklit eder (karar + fikir
// accepted + deep işi) ve derin araştırmayı bu süreçte çalıştırır (iş running
// açılır, çalışan worker onu almaz). Sonunda raporun özetini yazar.
//
//   npm run deep-once --workspace=@sra/worker -- --score 53
//   npm run deep-once --workspace=@sra/worker -- --report <report_id>
//   npm run deep-once --workspace=@sra/worker -- --job <deep_job_id>
//     (ajanlar yeniden çalışmaz: kayıtlı ajan çıktılarından sadece detaylı
//      raporu yeniden üretir; ör. Gemini geçici hata verdiyse)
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

const deps: ScanJobDeps = {
  store,
  log,
  runAgent: runScanAgent,
  search: searchWeb,
  makeModel: (onUsage, onFallback) => getModel("fast", process.env, onFallback, onUsage),
  runPreliminary: runPreliminaryAgent,
  makeMainModel: (onUsage, onFallback, onRetry) => getModel("main", process.env, onFallback, onUsage, onRetry),
  runFull: runFullReportAgent,
};

/** Yeni deep işi: "Kabul et"i taklit eder ve tüm derin araştırmayı çalıştırır */
async function newDeepJob(): Promise<{ job: JobRow; ideaId: string; language: string; finish: JobFinish }> {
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
  else throw new Error("Kullanım: --report <id>, --score <puan> ya da --job <deep_job_id>");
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
  const finish = await runDeepJob(job, deps);
  await store.finishJob(job.id, finish);
  return { job, ideaId, language, finish };
}

/** Bitmiş bir deep işinin detaylı raporunu kayıtlı ajan çıktılarından yeniden üretir */
async function reportOnly(jobId: string): Promise<{ job: JobRow; ideaId: string; language: string; finish: JobFinish }> {
  const { data, error } = await db
    .from("jobs")
    .select("*, idea_versions ( idea_id )")
    .eq("id", jobId)
    .eq("type", "deep")
    .maybeSingle();
  if (error || !data) throw new Error(`Deep işi bulunamadı: ${jobId}`);
  const job = data as JobRow & { idea_versions: { idea_id: string } };
  const context = await store.loadJobContext(job);
  const definition = IdeaDefinitionSchema.parse(context.definition);
  const locale = context.locale === "en" ? "en" : "tr";
  const { outputs, missing } = await loadAgentOutputs(db, job.id);
  const scan = await store.loadScanContext(job.idea_version_id);
  const budget = Number(job.budget_usd);
  const spentBefore = Number(job.spent_usd) || 0;
  log.info("detaylı rapor yeniden üretiliyor", { job: job.id, outputs: outputs.length, missing });

  // Rapor başarısız olunca yazılan ajan kaynakları (m1, c1...) kaynakçayla (s1...) değişecek
  await db.from("sources").delete().eq("job_id", job.id);
  const full = await runFullStep(
    { job, definition, locale, outputs, missing, preliminary: scan.preliminary, budget, spent: spentBefore },
    deps,
  );
  const spent = spentBefore + full.cost_usd;
  const finish: JobFinish = !full.ok
    ? { status: "partial", error: "Detaylı rapor üretilemedi", spent_usd: spent }
    : missing.length
      ? { status: "partial", error: `Başarısız ajanlar: ${missing.join(", ")}`, spent_usd: spent }
      : { status: "done", error: null, spent_usd: spent };
  const { error: updateError } = await db
    .from("jobs")
    .update({ status: finish.status, error: finish.error, spent_usd: round4(spent), finished_at: new Date().toISOString() })
    .eq("id", job.id);
  if (updateError) throw new Error(`İş güncellenemedi: ${updateError.message}`);
  return { job, ideaId: job.idea_versions.idea_id, language: locale, finish };
}

const started = Date.now();
const jobArg = arg("--job");
const { job, ideaId, language, finish } = jobArg ? await reportOnly(jobArg) : await newDeepJob();
const seconds = Math.round((Date.now() - started) / 1000);

const { data: report } = await db.from("reports").select("id, score, content, score_breakdown").eq("job_id", job.id).eq("kind", "full").maybeSingle();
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
      models: (report?.score_breakdown as { generated_by?: { models?: string[] } } | null)?.generated_by?.models ?? null,
      notes: content?.errors ?? null,
    },
    null,
    2,
  ),
);
