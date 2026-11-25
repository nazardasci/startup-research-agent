import {
  JOB_COLUMNS,
  REPORT_COLUMNS,
  RUN_COLUMNS,
  isTerminal,
  mergeRuns,
  toJob,
  toReport,
  toRun,
  type JobSnapshot,
  type ReportSnapshot,
  type Runs,
} from "../../../web/src/lib/jobs/progress.ts";
import { toIdeaItem, type IdeaListItem, type IdeaRow } from "./idea-status";
import { supabase } from "./supabase";
import type { Locale } from "./translate";

// Fikir verisi (RLS: sadece kullanıcının kendi fikirleri). İlerleme ekranının
// satır biçimleri ve birleştirme kuralları web ile aynı dosyadan gelir
// (web/src/lib/jobs/progress.ts, React'siz saf yardımcılar).

export async function fetchIdeas(limit = 50): Promise<IdeaListItem[]> {
  const { data, error } = await supabase
    .from("ideas")
    .select("id, title, status, created_at, idea_versions ( version_no, jobs ( status, type, created_at ), reports ( kind ) )")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data as unknown as IdeaRow[]).map(toIdeaItem);
}

export type IdeaProgress = {
  id: string;
  title: string;
  versionNo: number | null;
  job: JobSnapshot | null;
  runs: Runs;
  report: ReportSnapshot | null;
};

type VersionRow = { id: string; version_no: number; jobs: Record<string, unknown>[] | null };

/** Fikrin son sürümünün son işi, ajanları ve (iş bittiyse) ön raporu. Fikir yoksa null. */
export async function fetchIdeaProgress(id: string, locale: Locale): Promise<IdeaProgress | null> {
  const { data, error } = await supabase
    .from("ideas")
    .select(`id, title, idea_versions ( id, version_no, jobs ( ${JOB_COLUMNS} ) )`)
    .eq("id", id)
    .maybeSingle();
  // Geçersiz id (uuid değil): fikir yok
  if (error?.code === "22P02") return null;
  if (error) throw error;
  if (!data) return null;

  const versions = ((data.idea_versions ?? []) as VersionRow[]).sort((a, b) => b.version_no - a.version_no);
  const version = versions[0];
  const jobRow = [...(version?.jobs ?? [])].sort((a, b) => Date.parse(String(b.created_at)) - Date.parse(String(a.created_at)))[0];
  const job = jobRow ? toJob(jobRow) : null;
  const base = { id: String(data.id), title: String(data.title), versionNo: version?.version_no ?? null };
  if (!job) return { ...base, job: null, runs: {}, report: null };

  const state = await fetchJobState(job.id, job.type, locale);
  return { ...base, job: state.job ?? job, runs: state.runs, report: state.report };
}

/** Bir işin güncel durumu: Realtime bildiriminden ve yenilemeden sonra okunur */
export async function fetchJobState(jobId: string, type: JobSnapshot["type"], locale: Locale) {
  const [jobResult, runsResult] = await Promise.all([
    supabase.from("jobs").select(JOB_COLUMNS).eq("id", jobId).maybeSingle(),
    supabase.from("agent_runs").select(RUN_COLUMNS).eq("job_id", jobId),
  ]);
  if (jobResult.error) throw jobResult.error;
  if (runsResult.error) throw runsResult.error;
  const job = jobResult.data ? toJob(jobResult.data) : null;
  const runs = mergeRuns({}, (runsResult.data ?? []).map(toRun));
  // Worker raporu işi bitirmeden önce yazar: iş bittiyse rapor da okunur
  let report: ReportSnapshot | null = null;
  if (job && isTerminal(job.status) && type === "scan") {
    const { data, error } = await supabase.from("reports").select(REPORT_COLUMNS).eq("job_id", jobId).eq("kind", "preliminary").maybeSingle();
    if (error) throw error;
    report = toReport(data, locale);
  }
  return { job, runs, report };
}
