import { improveRoundsLeft } from "../../../web/src/lib/ideas/decision.ts";
import {
  JOB_COLUMNS,
  REPORT_COLUMNS,
  RUN_COLUMNS,
  mergeRuns,
  toJob,
  toReport,
  toRun,
  type JobSnapshot,
  type ReportSnapshot,
} from "../../../web/src/lib/jobs/progress.ts";
import { cachedTexts } from "../../../web/src/lib/reports/localize.ts";
import { buildVersions, comparisonBase, latestJobs, type DecisionInput, type IdeaDetail, type VersionInput } from "./idea-detail";
import { toIdeaItem, type IdeaListItem, type IdeaRow } from "./idea-status";
import { supabase } from "./supabase";
import type { Locale } from "./translate";

// Fikir verisi (RLS: sadece kullanıcının kendi fikirleri). Satır biçimleri ve
// birleştirme kuralları web ile aynı dosyalardan gelir (web/src/lib/jobs/progress.ts,
// web/src/lib/ideas/*.ts: React'siz saf yardımcılar). Okuma sırası web'deki
// ideas/[id]/page.tsx ile aynı.

/** Oturumdaki kullanıcının id'si (kurum üyesi kurumun fikirlerini de OKUYABİLİR; listeler sadece kendininkiler) */
async function sessionUserId(): Promise<string | null> {
  const { data } = await supabase.auth.getSession();
  return data.session?.user.id ?? null;
}

export async function fetchIdeas(limit = 50): Promise<IdeaListItem[]> {
  const userId = await sessionUserId();
  if (!userId) return [];
  const { data, error } = await supabase
    .from("ideas")
    .select("id, title, status, created_at, idea_versions ( version_no, jobs ( status, type, created_at ), reports ( kind ) )")
    .eq("user_id", userId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  return (data as unknown as IdeaRow[]).map(toIdeaItem);
}

type IdeaDetailRow = {
  id: string;
  title: string;
  status: string;
  improve_rounds: number;
  idea_versions: (Omit<VersionInput, "jobs"> & { jobs: Record<string, unknown>[] | null })[] | null;
};

const fail = (error: unknown) => {
  if (error) throw error;
};

async function runsOf(jobId: string) {
  const { data, error } = await supabase.from("agent_runs").select(RUN_COLUMNS).eq("job_id", jobId);
  fail(error);
  return mergeRuns({}, (data ?? []).map(toRun));
}

/** Fikrin tüm detayı (ilerleme, ön rapor, karar durumu, sürümler, karşılaştırma). Fikir yoksa null. */
export async function fetchIdeaDetail(id: string, locale: Locale): Promise<IdeaDetail | null> {
  const userId = await sessionUserId();
  if (!userId) return null;
  // Sadece kendi fikri (karar ekranı); kurum üyesinin başka fikirleri burada açılmaz
  const { data, error } = await supabase
    .from("ideas")
    .select(`id, title, status, improve_rounds, idea_versions ( id, version_no, definition, created_at, jobs ( ${JOB_COLUMNS} ) )`)
    .eq("id", id)
    .eq("user_id", userId)
    .maybeSingle();
  // Geçersiz id (uuid değil): fikir yok
  if (error?.code === "22P02") return null;
  fail(error);
  if (!data) return null;
  const idea = data as unknown as IdeaDetailRow;

  const versions: VersionInput[] = (idea.idea_versions ?? []).map((v) => ({ ...v, jobs: (v.jobs ?? []).map(toJob) }));
  const { latest, scanJob, deepJob } = latestJobs(versions);

  const [scanRuns, reportRow, deepRuns, fullRow, versionReports] = await Promise.all([
    scanJob ? runsOf(scanJob.id) : Promise.resolve({}),
    scanJob
      ? supabase.from("reports").select(REPORT_COLUMNS).eq("job_id", scanJob.id).eq("kind", "preliminary").maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    deepJob ? runsOf(deepJob.id) : Promise.resolve({}),
    deepJob
      ? supabase.from("reports").select("id, translations").eq("job_id", deepJob.id).eq("kind", "full").maybeSingle()
      : Promise.resolve({ data: null, error: null }),
    versions.length
      ? supabase
          .from("reports")
          .select(`idea_version_id, ${REPORT_COLUMNS}`)
          .in(
            "idea_version_id",
            versions.map((v) => v.id),
          )
          .eq("kind", "preliminary")
          .order("created_at")
      : Promise.resolve({ data: [], error: null }),
  ]);
  fail(reportRow.error);
  fail(fullRow.error);
  fail(versionReports.error);

  const report = toReport(reportRow.data as Record<string, unknown> | null, locale);
  // Aynı sürümün birden çok raporu varsa (yeniden tarama) en yenisi kalır
  const reportByVersion = new Map<string, ReportSnapshot | null>(
    ((versionReports.data ?? []) as unknown as (Record<string, unknown> & { idea_version_id: string })[]).map((row) => [
      row.idea_version_id,
      toReport(row, locale),
    ]),
  );
  const reportIds = [...reportByVersion.values()].flatMap((r) => (r ? [r.id] : []));
  const { data: decisionRows, error: decisionsError } = reportIds.length
    ? await supabase.from("decisions").select("report_id, choice, note").in("report_id", reportIds)
    : { data: [], error: null };
  fail(decisionsError);
  const decisions = (decisionRows ?? []) as DecisionInput[];

  const fullTranslations = (fullRow.data as { translations?: unknown } | null)?.translations;
  const deepTexts = fullRow.data ? (cachedTexts(fullTranslations, locale) ?? {}) : {};
  return {
    id: String(idea.id),
    title: report?.texts[idea.title] ?? deepTexts[idea.title] ?? String(idea.title),
    status: String(idea.status),
    roundsLeft: improveRoundsLeft(Number(idea.improve_rounds ?? 0)),
    versionNo: latest?.version_no ?? null,
    scan: scanJob ? { job: scanJob, runs: scanRuns } : null,
    report,
    decided: report ? decisions.some((d) => String(d.report_id) === report.id) : false,
    deep: deepJob ? { job: deepJob, runs: deepRuns } : null,
    fullReportId: fullRow.data ? String((fullRow.data as { id: string }).id) : null,
    deepTexts,
    versions: buildVersions(versions, reportByVersion, decisions),
    comparison: comparisonBase(versions, reportByVersion, decisions),
  };
}

/** Süren bir işin güncel durumu (Realtime bildiriminden ve yoklamadan sonra) */
export async function fetchJobState(jobId: string): Promise<{ job: JobSnapshot | null; runs: Awaited<ReturnType<typeof runsOf>> }> {
  const [jobResult, runs] = await Promise.all([supabase.from("jobs").select(JOB_COLUMNS).eq("id", jobId).maybeSingle(), runsOf(jobId)]);
  fail(jobResult.error);
  return { job: jobResult.data ? toJob(jobResult.data) : null, runs };
}
