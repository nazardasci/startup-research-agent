import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { z } from "zod";
import ActionNote from "@/components/app/ActionNote";
import PageHeader from "@/components/app/PageHeader";
import Loading from "@/components/Loading";
import JobProgress from "@/components/ideas/JobProgress";
import { improveRoundsLeft } from "@/lib/ideas/decision";
import { JOB_COLUMNS, mergeRuns, REPORT_COLUMNS, RUN_COLUMNS, toJob, toReport, toRun } from "@/lib/jobs/progress";
import { cachedTexts, type ReportLocale } from "@/lib/reports/localize";
import { createClient } from "@/lib/supabase/server";

// Fikir detayı: başlık, son versiyonun tarama işinin canlı ilerlemesi, ön rapor
// ve karar. İş, ajan, rapor ve karar satırları burada veritabanından okunur
// (yenilemede doğru durum); sonraki değişiklikleri JobProgress Realtime ile izler.
// Derin araştırma işi (Kabul et) varsa en üstte onun ilerlemesi ve bitince
// "Detaylı raporu aç" butonu; altında taramanın ön raporu ve kararı.
// id ve veri istek anında okunur; bu yüzden <Suspense> içinde (cacheComponents).

type IdeaRow = {
  id: string;
  title: string;
  status: string;
  improve_rounds: number;
  created_at: string;
  idea_versions: { id: string; version_no: number; jobs: Record<string, unknown>[] }[];
};

export default function IdeaDetailPage({ params }: PageProps<"/[locale]/ideas/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <IdeaDetail params={params} />
    </Suspense>
  );
}

async function IdeaDetail({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const t = await getTranslations("IdeaDetailPage");
  const format = await getFormatter();
  const supabase = await createClient();

  // RLS: kullanıcı sadece kendi fikrini görür; başkasının fikri "bulunamadı" olur
  const { data, error } = await supabase
    .from("ideas")
    .select(`id, title, status, improve_rounds, created_at, idea_versions ( id, version_no, jobs ( ${JOB_COLUMNS} ) )`)
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error("Fikir yüklenemedi");
  if (!data) notFound();

  const idea = data as unknown as IdeaRow;
  const latest = [...idea.idea_versions].sort((a, b) => b.version_no - a.version_no)[0];
  // Son versiyonun en yeni tarama ve derin araştırma işleri
  const jobs = (latest?.jobs ?? []).map(toJob).sort((a, b) => b.created_at.localeCompare(a.created_at));
  const job = jobs.find((j) => j.type === "scan");
  const deepJob = jobs.find((j) => j.type === "deep");

  const [{ data: runRows, error: runsError }, { data: reportRow, error: reportError }] = job
    ? await Promise.all([
        supabase.from("agent_runs").select(RUN_COLUMNS).eq("job_id", job.id),
        supabase.from("reports").select(REPORT_COLUMNS).eq("job_id", job.id).eq("kind", "preliminary").maybeSingle(),
      ])
    : [
        { data: [], error: null },
        { data: null, error: null },
      ];
  if (runsError || reportError) throw new Error("Ajan durumları yüklenemedi");

  const [{ data: deepRunRows, error: deepRunsError }, { data: fullRow, error: fullError }] = deepJob
    ? await Promise.all([
        supabase.from("agent_runs").select(RUN_COLUMNS).eq("job_id", deepJob.id),
        supabase.from("reports").select("id, translations").eq("job_id", deepJob.id).eq("kind", "full").maybeSingle(),
      ])
    : [
        { data: [], error: null },
        { data: null, error: null },
      ];
  if (deepRunsError || fullError) throw new Error("Derin araştırma durumu yüklenemedi");
  const fullReportId = fullRow ? String(fullRow.id) : null;
  const runs = mergeRuns({}, (runRows ?? []).map(toRun));
  const locale = (await getLocale()) as ReportLocale;
  const report = toReport(reportRow, locale);
  const deepTexts = fullRow ? (cachedTexts(fullRow.translations, locale) ?? {}) : {};
  const title = report?.texts[idea.title] ?? deepTexts[idea.title] ?? idea.title;

  const { data: decisionRow } = report
    ? await supabase.from("decisions").select("id").eq("report_id", report.id).maybeSingle()
    : { data: null };

  return (
    <>
      <PageHeader
        title={title}
        description={t("createdAt", { date: format.dateTime(new Date(idea.created_at), { dateStyle: "long" }) })}
      />

      {deepJob && (
        <section aria-labelledby="job-status-deep" className="border-t border-border py-6">
          <JobProgress
            key={deepJob.id}
            initialJob={deepJob}
            initialRuns={mergeRuns({}, (deepRunRows ?? []).map(toRun))}
            initialFullReportId={fullReportId}
            initialRunTexts={deepTexts}
            versionNo={latest?.version_no ?? null}
          />
        </section>
      )}

      {job ? (
        <section aria-labelledby="job-status-scan" className="border-y border-border py-6">
          {/* key: başka bir işe geçilirse durum sıfırlansın */}
          <JobProgress
            key={job.id}
            initialJob={job}
            initialRuns={runs}
            initialReport={report}
            decision={{
              ideaId: idea.id,
              ideaStatus: idea.status,
              decided: Boolean(decisionRow),
              roundsLeft: improveRoundsLeft(idea.improve_rounds),
              fullReportReady: Boolean(fullReportId),
            }}
            versionNo={latest?.version_no ?? null}
          />
        </section>
      ) : (
        <ActionNote
          title={t("empty.title")}
          body={t("empty.body")}
          action={{ label: t("empty.action"), href: "/ideas" }}
        />
      )}
    </>
  );
}
