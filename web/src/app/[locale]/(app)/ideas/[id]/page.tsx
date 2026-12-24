import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { IdeaDefinitionSchema, type IdeaDefinition } from "@sra/shared";
import { z } from "zod";
import ActionNote from "@/components/app/ActionNote";
import PageHeader from "@/components/app/PageHeader";
import Loading from "@/components/Loading";
import JobProgress from "@/components/ideas/JobProgress";
import type { ComparisonBase } from "@/components/ideas/VersionComparison";
import VersionHistory, { type VersionView } from "@/components/ideas/VersionHistory";
import { improveRoundsLeft, type DecisionChoice } from "@/lib/ideas/decision";
import { JOB_COLUMNS, mergeRuns, REPORT_COLUMNS, RUN_COLUMNS, toJob, toReport, toRun } from "@/lib/jobs/progress";
import { cachedTexts, type ReportLocale } from "@/lib/reports/localize";
import { requireUser } from "@/lib/auth/user";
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
  idea_versions: {
    id: string;
    version_no: number;
    definition: unknown;
    created_at: string;
    jobs: Record<string, unknown>[];
  }[];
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

  // Sadece kendi fikri (user_id): kurum üyesi başkasının fikrini RLS ile okuyabilir ama bu sayfa
  // karar ekranıdır; başkasının fikri "bulunamadı" olur (kurum grubundaki raporlar /reports'ta açılır)
  const user = await requireUser();
  const { data, error } = await supabase
    .from("ideas")
    .select(`id, title, status, improve_rounds, created_at, idea_versions ( id, version_no, definition, created_at, jobs ( ${JOB_COLUMNS} ) )`)
    .eq("id", id)
    .eq("user_id", user.id)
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

  // Sürüm geçmişi: her sürümün son ön raporu ve o rapora verilen karar
  const versions = [...idea.idea_versions].sort((a, b) => a.version_no - b.version_no);
  const { data: versionReportRows, error: versionReportsError } = await supabase
    .from("reports")
    .select(`idea_version_id, ${REPORT_COLUMNS}`)
    .in(
      "idea_version_id",
      versions.map((v) => v.id),
    )
    .eq("kind", "preliminary")
    .order("created_at");
  if (versionReportsError) throw new Error("Sürüm raporları yüklenemedi");
  const reportByVersion = new Map(
    ((versionReportRows ?? []) as unknown as (Record<string, unknown> & { idea_version_id: string })[]).map((row) => [
      row.idea_version_id,
      toReport(row, locale),
    ]),
  );
  const reportIds = [...reportByVersion.values()].flatMap((r) => (r ? [r.id] : []));
  const { data: decisionRows, error: decisionsError } = reportIds.length
    ? await supabase.from("decisions").select("report_id, choice, note").in("report_id", reportIds)
    : { data: [], error: null };
  if (decisionsError) throw new Error("Sürüm kararları yüklenemedi");
  const decisionByReport = new Map((decisionRows ?? []).map((d) => [String(d.report_id), d]));
  const definitionOf = (value: unknown): IdeaDefinition | null => {
    const parsed = IdeaDefinitionSchema.safeParse(value);
    return parsed.success ? parsed.data : null;
  };
  const versionViews: VersionView[] = versions.map((version) => {
    const versionReport = reportByVersion.get(version.id) ?? null;
    const row = versionReport ? decisionByReport.get(versionReport.id) : undefined;
    const lastJob = version.jobs
      .map(toJob)
      .filter((j) => j.type === "scan")
      .sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
    return {
      id: version.id,
      versionNo: version.version_no,
      createdAt: version.created_at,
      definition: definitionOf(version.definition),
      score: versionReport?.score ?? null,
      band: versionReport?.band ?? null,
      decision: row ? { choice: row.choice as DecisionChoice, note: row.note ?? null } : null,
      jobStatus: lastJob?.status ?? null,
    };
  });

  // Karşılaştırma: son sürümden önceki, raporu olan en yakın sürüm
  const latestIndex = versions.length - 1;
  let comparison: ComparisonBase | undefined;
  for (let i = latestIndex - 1; i >= 0 && !comparison; i--) {
    const base = reportByVersion.get(versions[i].id);
    if (!base) continue;
    comparison = {
      versionNo: versions[i].version_no,
      score: base.score,
      content: {
        flags: base.content.flags,
        scores: base.content.scores.map(({ criterion, value }) => ({ criterion, value })),
      },
      definition: definitionOf(versions[i].definition),
      nextDefinition: definitionOf(versions[latestIndex].definition),
      change: decisionByReport.get(base.id)?.note ?? null,
      missingAgents: base.content.missing_agents,
    };
  }

  return (
    <>
      <PageHeader
        title={title}
        description={t("createdAt", { date: format.dateTime(new Date(idea.created_at), { dateStyle: "long" }) })}
      />

      <VersionHistory versions={versionViews} />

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
            comparison={comparison}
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
