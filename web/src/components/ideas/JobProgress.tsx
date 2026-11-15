"use client";

import { useEffect, useState } from "react";
import { useFormatter, useTranslations } from "next-intl";
import {
  CircleAlertIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CircleXIcon,
  ExternalLinkIcon,
  HandCoinsIcon,
  ScrollTextIcon,
  TrendingUpIcon,
  UsersIcon,
  type LucideIcon,
} from "lucide-react";
import type { AgentName } from "@sra/shared";
import { DecisionArea, type DecisionState } from "@/components/ideas/DecisionPanel";
import PreliminaryReportCard from "@/components/ideas/PreliminaryReportCard";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Spinner } from "@/components/ui/spinner";
import { createClient } from "@/lib/supabase/client";
import {
  AGENTS,
  JOB_COLUMNS,
  REPORT_COLUMNS,
  RUN_COLUMNS,
  budgetRatio,
  elapsedSeconds,
  isReportPending,
  isTerminal,
  mergeJob,
  mergeRuns,
  runSeconds,
  sourceLinks,
  splitDuration,
  summaryLines,
  toJob,
  toReport,
  toRun,
  type JobSnapshot,
  type ReportSnapshot,
  type RunSnapshot,
  type RunStatus,
  type Runs,
} from "@/lib/jobs/progress";

// Tarama işinin canlı ilerleme ekranı.
// İlk durum sunucudan (veritabanından) gelir; sayfa yenilense de doğru görünür.
// Sonra Supabase Realtime ile jobs ve agent_runs değişiklikleri dinlenir (RLS:
// kullanıcı sadece kendi işini alır). Bir değişiklik bildirilince satırlar
// veritabanından yeniden okunur; böylece büyük "output" alanı bildirime sığmasa
// da ekran doğru kalır. Realtime bağlanamazsa 3 saniyede bir yenilenir.
// İş bitince (done/partial/failed) dinleme ve yenileme durur; o son okumada
// ön rapor da okunur (worker raporu işi bitirmeden önce yazar).
// Ön rapor varsa ajan kartlarının üstünde gösterilir; altında karar alanı.

const POLL_MS = 3000;
/** Realtime bu sürede bağlanmazsa yenilemeye geçilir (bağlanınca yenileme durur) */
const CONNECT_TIMEOUT_MS = 5000;
/** Arka arkaya gelen bildirimler tek okumada toplanır */
const REFRESH_DEBOUNCE_MS = 250;

const AGENT_ICONS: Record<AgentName, LucideIcon> = {
  market: TrendingUpIcon,
  competitors: UsersIcon,
  patents: ScrollTextIcon,
  grants: HandCoinsIcon,
};

type Mode = "connecting" | "live" | "polling";


export default function JobProgress({
  initialJob,
  initialRuns,
  initialReport,
  decision,
  versionNo,
}: {
  initialJob: JobSnapshot;
  initialRuns: Runs;
  initialReport: ReportSnapshot | null;
  decision: DecisionState;
  versionNo: number | null;
}) {
  const page = useTranslations("IdeaDetailPage");
  const t = useTranslations("IdeaDetailPage.progress");
  const format = useFormatter();
  const [job, setJob] = useState(initialJob);
  const [runs, setRuns] = useState(initialRuns);
  const [report, setReport] = useState(initialReport);
  const [mode, setMode] = useState<Mode>("connecting");
  const [pollError, setPollError] = useState(false);
  // Saat sadece tarayıcıda işler (sunucu ve tarayıcı çıktısı aynı kalsın)
  const [now, setNow] = useState<number | null>(null);

  const jobId = job.id;
  const terminal = isTerminal(job.status);

  useEffect(() => {
    if (terminal) return;
    const tick = () => setNow(Date.now());
    const first = setTimeout(tick, 0);
    const timer = setInterval(tick, 1000);
    return () => {
      clearTimeout(first);
      clearInterval(timer);
    };
  }, [terminal]);

  useEffect(() => {
    if (terminal) return;
    const supabase = createClient();
    let cancelled = false;
    let pollTimer: ReturnType<typeof setInterval> | undefined;
    let debounce: ReturnType<typeof setTimeout> | undefined;

    const refresh = async () => {
      const [jobResult, runsResult] = await Promise.all([
        supabase.from("jobs").select(JOB_COLUMNS).eq("id", jobId).maybeSingle(),
        supabase.from("agent_runs").select(RUN_COLUMNS).eq("job_id", jobId),
      ]);
      // İş bittiyse rapor da aynı okumada alınır: durum değişince bu efekt kapanır
      const reportResult =
        jobResult.data && isTerminal(String(jobResult.data.status))
          ? await supabase.from("reports").select(REPORT_COLUMNS).eq("job_id", jobId).eq("kind", "preliminary").maybeSingle()
          : null;
      if (cancelled) return;
      if (reportResult?.data) setReport(toReport(reportResult.data));
      const failed = Boolean(jobResult.error || runsResult.error || reportResult?.error);
      if (failed) console.warn("[JobProgress] durum okunamadı", jobResult.error ?? runsResult.error);
      setPollError(failed);
      const jobRow = jobResult.data;
      const runRows = runsResult.data;
      if (jobRow) setJob((prev) => mergeJob(prev, toJob(jobRow)));
      if (runRows) setRuns((prev) => mergeRuns(prev, runRows.map(toRun)));
    };
    const scheduleRefresh = () => {
      clearTimeout(debounce);
      debounce = setTimeout(() => void refresh(), REFRESH_DEBOUNCE_MS);
    };
    const startPolling = () => {
      if (cancelled || pollTimer) return;
      setMode("polling");
      void refresh();
      pollTimer = setInterval(() => void refresh(), POLL_MS);
    };
    const stopPolling = () => {
      clearInterval(pollTimer);
      pollTimer = undefined;
    };

    const connectTimer = setTimeout(startPolling, CONNECT_TIMEOUT_MS);
    const channel = supabase
      // wait: SUBSCRIBED, sunucu değişiklik aboneliğini gerçekten kurunca gelir
      .channel(`job-progress:${jobId}`, { config: { postgres_changes_options: { wait: true } } })
      .on("postgres_changes", { event: "*", schema: "public", table: "jobs", filter: `id=eq.${jobId}` }, scheduleRefresh)
      .on("postgres_changes", { event: "*", schema: "public", table: "agent_runs", filter: `job_id=eq.${jobId}` }, scheduleRefresh)
      .subscribe((status, err) => {
        if (cancelled) return;
        if (status === "SUBSCRIBED") {
          clearTimeout(connectTimer);
          stopPolling();
          setMode("live");
          // Sayfa yüklenmesiyle abonelik arasında kaçan değişiklikler için
          void refresh();
        } else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") {
          console.warn("[JobProgress] Realtime bağlantısı yok, yenilemeye geçiliyor:", status, err);
          clearTimeout(connectTimer);
          startPolling();
        }
      });

    return () => {
      cancelled = true;
      clearTimeout(connectTimer);
      clearTimeout(debounce);
      stopPolling();
      void supabase.removeChannel(channel);
    };
  }, [jobId, terminal]);

  const duration = (seconds: number | null) => {
    if (seconds == null) return t("noValue");
    const parts = splitDuration(seconds);
    return parts.minutes ? t("durationMinutes", parts) : t("durationSeconds", parts);
  };
  const usd = (value: number) =>
    format.number(value, { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 4 });

  const ratio = budgetRatio(job);
  const jobElapsed = job.started_at ? elapsedSeconds(job.started_at, job.finished_at, now ?? Date.parse(job.started_at)) : null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 id="job-status" className="text-lg font-semibold text-foreground">
            {page(`jobType.${job.type}`)}
          </h2>
          <span className="rounded-md bg-surface-2 px-2 py-0.5 text-sm text-foreground">
            {page(`jobStatus.${job.status}`)}
          </span>
        </div>
        <p className="max-w-prose text-muted-foreground">{page(`jobBody.${job.status}`)}</p>
        {versionNo != null && (
          <p className="text-sm text-muted-foreground">{page("version", { number: versionNo })}</p>
        )}
      </div>

      <div className="flex flex-col gap-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
        <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
          <div className="min-w-48 flex-1">
            <div className="flex items-baseline justify-between gap-3 text-sm">
              <span id="budget-label" className="text-muted-foreground">
                {t("budget")}
              </span>
              <span className="font-mono tabular-nums text-foreground">
                {t("budgetValue", { spent: usd(job.spent_usd), budget: usd(job.budget_usd) })}
              </span>
            </div>
            <div
              role="meter"
              aria-labelledby="budget-label"
              aria-valuemin={0}
              aria-valuemax={job.budget_usd}
              aria-valuenow={Math.min(job.spent_usd, job.budget_usd)}
              aria-valuetext={t("budgetValue", { spent: usd(job.spent_usd), budget: usd(job.budget_usd) })}
              className="mt-2 h-2 overflow-hidden rounded-full bg-surface-2"
            >
              <div
                className="h-full rounded-full bg-brand transition-[width] duration-500"
                style={{ width: `${(ratio * 100).toFixed(1)}%` }}
              />
            </div>
          </div>
          <div className="text-sm">
            <span className="text-muted-foreground">{t("elapsed")}: </span>
            <span className="font-mono tabular-nums text-foreground">
              {jobElapsed == null ? t("notStarted") : duration(jobElapsed)}
            </span>
          </div>
        </div>
        {!terminal && (
          <p className="flex items-center gap-2 text-xs text-muted-foreground" aria-live="polite">
            {mode === "live" && (
              <>
                <span className="size-2 rounded-full bg-brand" aria-hidden="true" />
                {t("live")}
              </>
            )}
            {mode === "polling" && (pollError ? t("pollingError") : t("polling"))}
          </p>
        )}
      </div>

      {isReportPending(job, runs) && (
        <p className="flex items-center gap-2 text-sm text-foreground" aria-live="polite">
          <Spinner className="text-brand" />
          {t("reportPending")}
        </p>
      )}
      {terminal && job.status !== "failed" && !report && (
        <p className="text-sm text-muted-foreground">{t("reportMissing")}</p>
      )}

      {job.status === "failed" && (
        <Alert variant="destructive">
          <CircleXIcon />
          <AlertDescription>{t("jobFailed")}</AlertDescription>
        </Alert>
      )}
      {job.status === "partial" && (
        <Alert>
          <CircleAlertIcon />
          <AlertDescription>{t("jobPartial")}</AlertDescription>
        </Alert>
      )}

      {report && (
        <PreliminaryReportCard report={report}>
          <DecisionArea reportId={report.id} pivots={report.content.pivots} decision={decision} />
        </PreliminaryReportCard>
      )}

      <h2 className="sr-only">{t("agentsHeading")}</h2>
      <ul className="grid gap-4 md:grid-cols-2">
        {AGENTS.map((agent) => (
          <AgentCard
            key={agent}
            agent={agent}
            run={runs[agent]}
            jobFinished={terminal}
            durationLabel={duration(runSeconds(runs[agent], now))}
            costLabel={runs[agent] && runs[agent].status !== "waiting" ? usd(runs[agent].cost_usd) : t("noValue")}
          />
        ))}
      </ul>
    </div>
  );
}

function StatusBadge({ status }: { status: RunStatus }) {
  const t = useTranslations("IdeaDetailPage.progress");
  const icon = {
    waiting: <CircleDashedIcon className="size-4 text-muted-foreground" aria-hidden="true" />,
    running: <Spinner className="text-brand" />,
    done: <CircleCheckIcon className="size-4 text-foreground" aria-hidden="true" />,
    partial: <CircleAlertIcon className="size-4 text-foreground" aria-hidden="true" />,
    failed: <CircleXIcon className="size-4 text-destructive" aria-hidden="true" />,
  }[status];
  return (
    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-surface-2 px-2 py-0.5 text-xs text-foreground">
      {icon}
      {t(`runStatus.${status}`)}
    </span>
  );
}

function AgentCard({
  agent,
  run,
  jobFinished,
  durationLabel,
  costLabel,
}: {
  agent: AgentName;
  run: RunSnapshot | undefined;
  jobFinished: boolean;
  durationLabel: string;
  costLabel: string;
}) {
  const t = useTranslations("IdeaDetailPage.progress");
  const Icon = AGENT_ICONS[agent];
  // Satır henüz yoksa ajan bekliyor; iş bittiyse ve satır hiç oluşmadıysa hata
  const status: RunStatus = run?.status ?? (jobFinished ? "failed" : "waiting");
  const output = run?.output ?? null;
  const finished = status === "done" || status === "partial";
  const lines = output ? summaryLines(output) : [];
  const links = output ? sourceLinks(output) : [];
  const headingId = `agent-${agent}`;

  return (
    <li aria-labelledby={headingId} className="flex flex-col gap-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      <div className="flex items-center justify-between gap-3">
        <h3 id={headingId} className="flex items-center gap-2 font-heading text-base font-medium text-foreground">
          <Icon className="size-4 text-muted-foreground" aria-hidden="true" />
          {t(`agents.${agent}`)}
        </h3>
        <StatusBadge status={status} />
      </div>

      <dl className="grid grid-cols-3 gap-2 text-sm">
        <div>
          <dt className="text-xs text-muted-foreground">{t("duration")}</dt>
          <dd className="font-mono tabular-nums text-foreground">{durationLabel}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{t("cost")}</dt>
          <dd className="font-mono tabular-nums text-foreground">{costLabel}</dd>
        </div>
        <div>
          <dt className="text-xs text-muted-foreground">{t("findings")}</dt>
          <dd className="font-mono tabular-nums text-foreground">{output ? output.findings.length : t("noValue")}</dd>
        </div>
      </dl>

      {status === "partial" && <p className="text-sm text-muted-foreground">{t("runPartial")}</p>}
      {status === "failed" && <p className="text-sm text-destructive">{t("runFailed")}</p>}
      {finished && !output && <p className="text-sm text-muted-foreground">{t("runEmpty")}</p>}

      {finished && lines.length > 0 && (
        <div className="border-t border-border pt-3">
          <p className="sr-only">{t("summary")}</p>
          <ul className="flex flex-col gap-1 text-sm text-foreground">
            {lines.map((line) => (
              <li key={line} className="line-clamp-2">
                {line}
              </li>
            ))}
          </ul>
        </div>
      )}

      {finished && links.length > 0 && (
        <div>
          <p className="text-xs text-muted-foreground">{t("sources")}</p>
          <ul className="mt-1 flex flex-wrap gap-1.5">
            {links.map((link) => (
              <li key={link.url}>
                <a
                  href={link.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  title={link.title}
                  className="inline-flex max-w-56 items-center gap-1 rounded-sm bg-surface-2 px-1.5 py-0.5 text-xs text-brand hover:text-brand-hover focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <span className="truncate">{link.host}</span>
                  <ExternalLinkIcon className="size-3 shrink-0" aria-hidden="true" />
                  <span className="sr-only">{t("opensInNewTab")}</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}
    </li>
  );
}
