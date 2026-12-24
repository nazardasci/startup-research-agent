"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import {
  CircleAlertIcon,
  CircleCheckIcon,
  CircleDashedIcon,
  CircleXIcon,
  ExternalLinkIcon,
  FileTextIcon,
  HandCoinsIcon,
  ScrollTextIcon,
  TrendingUpIcon,
  UsersIcon,
  type LucideIcon,
} from "lucide-react";
import type { AgentName } from "@sra/shared";
import { DecisionArea, RetryScan, type DecisionState } from "@/components/ideas/DecisionPanel";
import PreliminaryReportCard from "@/components/ideas/PreliminaryReportCard";
import VersionComparison, { type ComparisonBase } from "@/components/ideas/VersionComparison";
import ReportTranslator from "@/components/reports/ReportTranslator";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Link, useRouter } from "@/i18n/navigation";
import { pivotReasons } from "@/lib/ideas/versions";
import { cn } from "@/lib/utils";
import type { ReportLocale } from "@/lib/reports/localize";
import { createClient } from "@/lib/supabase/client";
import {
  AGENTS,
  JOB_COLUMNS,
  REPORT_COLUMNS,
  RUN_COLUMNS,
  elapsedSeconds,
  isReportPending,
  isTerminal,
  mergeJob,
  mergeRuns,
  runSeconds,
  shouldRefreshPage,
  sourceLinks,
  staleGrantPrograms,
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
// Derin araştırma işinde (deep) ön rapor yerine, detaylı rapor yazılınca
// "Detaylı raporu aç" butonu görünür.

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
  initialReport = null,
  initialFullReportId = null,
  initialRunTexts = {},
  decision,
  versionNo,
  comparison,
}: {
  initialJob: JobSnapshot;
  initialRuns: Runs;
  initialReport?: ReportSnapshot | null;
  /** Derin araştırma işinin detaylı raporu (reports, kind "full") */
  initialFullReportId?: string | null;
  /** Derin işin ajan özetlerinin çevirileri */
  initialRunTexts?: Record<string, string>;
  decision?: DecisionState;
  versionNo: number | null;
  /** Önceki sürüm: yeni ön rapor gelince karşılaştırma kartı */
  comparison?: ComparisonBase;
}) {
  const page = useTranslations("IdeaDetailPage");
  const t = useTranslations("IdeaDetailPage.progress");
  const locale = useLocale() as ReportLocale;
  const router = useRouter();
  const [deepTexts, setDeepTexts] = useState(initialRunTexts);
  const [job, setJob] = useState(initialJob);
  const [runs, setRuns] = useState(initialRuns);
  const [report, setReport] = useState(initialReport);
  const [fullReportId, setFullReportId] = useState(initialFullReportId);
  const deep = initialJob.type === "deep";
  const [mode, setMode] = useState<Mode>("connecting");
  const [pollError, setPollError] = useState(false);
  // Saat sadece tarayıcıda işler (sunucu ve tarayıcı çıktısı aynı kalsın)
  const [now, setNow] = useState<number | null>(null);

  const jobId = job.id;
  const terminal = isTerminal(job.status);

  // İş bu ekran açıkken bitince (tarama ya da derin) sayfanın sunucu verisi bir kez yenilenir:
  // başlıktaki sürüm geçmişi / özet satırı (puan, bant) da güncellensin. refreshed ref'i ve
  // açılıştaki durum tekrar yenilemeyi önler (yeni props bu bileşenin durumunu sıfırlamaz).
  const statusAtMount = useRef(initialJob.status);
  const refreshed = useRef(false);
  useEffect(() => {
    if (!shouldRefreshPage(statusAtMount.current, job.status, refreshed.current)) return;
    refreshed.current = true;
    router.refresh();
  }, [job.status, router]);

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
      const finished = jobResult.data && isTerminal(String(jobResult.data.status));
      const reportResult = !finished
        ? null
        : deep
          ? await supabase.from("reports").select("id").eq("job_id", jobId).eq("kind", "full").maybeSingle()
          : await supabase.from("reports").select(REPORT_COLUMNS).eq("job_id", jobId).eq("kind", "preliminary").maybeSingle();
      if (cancelled) return;
      if (reportResult?.data) {
        if (deep) setFullReportId(String(reportResult.data.id));
        else setReport(toReport(reportResult.data, locale));
      }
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
  }, [jobId, terminal, deep, locale]);

  // Ön rapor arayüz dilinde değilse çevrilir; bitince çeviri okunur
  const reloadReport = useCallback(async () => {
    if (!report) return;
    const { data, error } = await createClient().from("reports").select(REPORT_COLUMNS).eq("id", report.id).maybeSingle();
    if (error || !data) throw new Error("report");
    const next = toReport(data, locale);
    if (!next || next.needsTranslation) throw new Error("translation");
    setReport(next);
    router.refresh(); // sayfa başlığı da çevrilmiş haliyle gelsin
  }, [report, locale, router]);

  // Derin işin kart özetleri detaylı raporun önbelleğinden gelir; yoksa çevrilir.
  // Kartlar beklemez: çeviri bitene kadar orijinal metin görünür.
  useEffect(() => {
    if (!deep || !fullReportId) return;
    let cancelled = false;
    const read = async () => {
      const { data, error } = await createClient()
        .from("reports")
        .select(`language:content->>language, texts:translations->${locale}->texts`)
        .eq("id", fullReportId)
        .maybeSingle();
      if (error || !data) throw new Error("texts");
      return data as unknown as { language: string | null; texts: Record<string, string> | null };
    };
    void (async () => {
      try {
        let row = await read();
        if (row.language === locale) return;
        if (!row.texts) {
          const response = await fetch(`/api/reports/${fullReportId}/translate`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ locale }),
          });
          if (!response.ok) throw new Error("translate");
          row = await read();
        }
        if (!cancelled && row.texts) setDeepTexts(row.texts);
      } catch (error) {
        console.warn("[JobProgress] ajan özetleri çevrilemedi", error);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [deep, fullReportId, locale]);

  const duration = (seconds: number | null) => {
    if (seconds == null) return t("noValue");
    const parts = splitDuration(seconds);
    return parts.minutes ? t("durationMinutes", parts) : t("durationSeconds", parts);
  };
  const jobElapsed = job.started_at ? elapsedSeconds(job.started_at, job.finished_at, now ?? Date.parse(job.started_at)) : null;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <h2 id={`job-status-${job.type}`} className="text-lg font-semibold text-foreground">
            {page(`jobType.${job.type}`)}
          </h2>
          <span className="rounded-md bg-surface-2 px-2 py-0.5 text-sm text-foreground">
            {page(`jobStatus.${job.status}`)}
          </span>
        </div>
        <p className="max-w-prose text-muted-foreground">
          {deep ? page(`jobBodyDeep.${job.status}`) : page(`jobBody.${job.status}`)}
        </p>
        {versionNo != null && (
          <p className="text-sm text-muted-foreground">{page("version", { number: versionNo })}</p>
        )}
      </div>

      <div className="flex flex-col gap-2 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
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
          {deep ? t("fullReportPending") : t("reportPending")}
        </p>
      )}
      {job.status === "done" && !(deep ? fullReportId : report) && (
        <p className="text-sm text-muted-foreground">{deep ? t("fullReportMissing") : t("reportMissing")}</p>
      )}

      {job.status === "failed" && (
        <Alert variant="destructive">
          <CircleXIcon />
          <AlertDescription>{deep ? t("jobFailedDeep") : t("jobFailed")}</AlertDescription>
        </Alert>
      )}
      {job.status === "partial" && (
        <Alert>
          <CircleAlertIcon />
          {/* Nedeni (ör. iş sınırı) kullanıcıya yazılmaz; nötr not */}
          <AlertDescription>
            {(deep ? fullReportId : report) ? t("jobPartial") : deep ? t("fullReportMissing") : t("jobPartialNoReport")}
          </AlertDescription>
        </Alert>
      )}

      {deep && fullReportId && (
        <Link href={`/reports/${fullReportId}`} className={cn(buttonVariants({ size: "lg" }), "self-start")}>
          <FileTextIcon aria-hidden="true" />
          {t("openFullReport")}
        </Link>
      )}

      {!deep && terminal && !report && decision?.ideaStatus === "draft" && <RetryScan ideaId={decision.ideaId} />}

      {!deep && report && comparison && versionNo != null && (
        <VersionComparison base={comparison} report={report} versionNo={versionNo} />
      )}

      {!deep && report && decision && (
        <PreliminaryCard report={report} reload={reloadReport} decision={decision} />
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
            texts={deep ? deepTexts : (report?.texts ?? {})}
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
  texts,
}: {
  agent: AgentName;
  run: RunSnapshot | undefined;
  jobFinished: boolean;
  durationLabel: string;
  texts: Record<string, string>;
}) {
  const t = useTranslations("IdeaDetailPage.progress");
  const Icon = AGENT_ICONS[agent];
  // Satır henüz yoksa ajan bekliyor; iş bittiyse ve satır hiç oluşmadıysa hata
  const status: RunStatus = run?.status ?? (jobFinished ? "failed" : "waiting");
  const output = run?.output ?? null;
  const finished = status === "done" || status === "partial";
  const lines = output ? summaryLines(output).map((line) => texts[line] ?? line) : [];
  const stale = output ? staleGrantPrograms(output) : [];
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

      <dl className="grid grid-cols-2 gap-2 text-sm">
        <div>
          <dt className="text-xs text-muted-foreground">{t("duration")}</dt>
          <dd className="font-mono tabular-nums text-foreground">{durationLabel}</dd>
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

      {finished && stale.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {t("staleGrants")}: {stale.join(", ")}
        </p>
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

function PreliminaryCard({
  report,
  reload,
  decision,
}: {
  report: ReportSnapshot;
  reload: () => Promise<void>;
  decision: DecisionState;
}) {
  const card = (
    <PreliminaryReportCard report={report}>
      <DecisionArea reportId={report.id} reasons={pivotReasons(report.content)} decision={decision} />
    </PreliminaryReportCard>
  );
  if (!report.needsTranslation) return card;
  return (
    <ReportTranslator key={report.id} reportId={report.id} onDone={reload}>
      {card}
    </ReportTranslator>
  );
}
