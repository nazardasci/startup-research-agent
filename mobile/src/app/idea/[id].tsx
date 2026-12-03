import { useEffect, useState } from "react";
import type { AgentName } from "@sra/shared";
import { RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import { pivotReasons } from "../../../../web/src/lib/ideas/versions.ts";
import { AGENTS, isReportPending, isTerminal, type ReportSnapshot } from "../../../../web/src/lib/jobs/progress.ts";
import AgentCard from "@/components/AgentCard";
import DecisionArea, { RetryScan } from "@/components/DecisionArea";
import JobStatusCard from "@/components/JobStatusCard";
import PreliminaryReport from "@/components/PreliminaryReport";
import { Card } from "@/components/Section";
import { VersionComparison, VersionTabs } from "@/components/Versions";
import { Body, Button, EmptyState, Heading, Loading, Notice } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { activeTrack, canRetryScan, decisionView, type IdeaDetail as Detail, type JobTrack } from "@/lib/idea-detail";
import { colors, fonts, space } from "@/lib/theme";
import { useIdeaProgress, type LiveMode } from "@/lib/use-idea-progress";
import { useReportTranslation } from "@/lib/use-report-translation";

// Fikir detayı (web'deki ideas/[id] sayfası ile aynı akış):
//   - Sürüm geçmişi (v1 / v2 / v3 sekmeleri)
//   - Derin araştırma varsa en üstte: "Detaylı rapor hazırlanıyor", canlı ilerleme,
//     bitince "Detaylı raporu aç"
//   - Son sürümün taraması: canlı ilerleme, önceki sürümle karşılaştırma,
//     ön rapor ve karar (Ele / İyileştir / Kabul et)
// Canlı izleme: Realtime, koparsa 3 sn'de bir yenileme (use-idea-progress).

export default function IdeaDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, locale } = useI18n();
  const { data, error, mode, refreshing, refresh } = useIdeaProgress(String(id), locale);
  const [now, setNow] = useState(() => Date.now());

  const running = Boolean(activeTrack(data));
  useEffect(() => {
    if (!running) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [running]);

  if (data === undefined) {
    return error ? (
      <EmptyState
        icon="cloud-offline-outline"
        title={t("AppStatus.error.title")}
        body={t("Mobile.loadError")}
        action={<Button variant="secondary" label={t("Mobile.retry")} onPress={refresh} loading={refreshing} />}
      />
    ) : (
      <Loading />
    );
  }
  if (data === null) return <EmptyState icon="search-outline" title={t("AppStatus.notFound.title")} body={t("Mobile.idea.notFound")} />;

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.brand} colors={[colors.brand]} />}
    >
      <View style={styles.head}>
        {data.versionNo != null && <Text style={styles.kicker}>{t("Mobile.idea.version", { number: data.versionNo })}</Text>}
        <Heading>{data.title}</Heading>
      </View>

      {data.versions.length > 1 && <VersionTabs versions={data.versions} />}

      {data.deep && <DeepSection detail={data} track={data.deep} now={now} mode={mode} error={error} />}

      {data.scan ? (
        <ScanSection detail={data} track={data.scan} now={now} mode={mode} error={error} onChanged={refresh} />
      ) : (
        <Notice>{t("Mobile.idea.noJob")}</Notice>
      )}
    </ScrollView>
  );
}

type SectionProps = { detail: Detail; track: JobTrack; now: number; mode: LiveMode; error: boolean };

function DeepSection({ detail, track, now, mode, error }: SectionProps) {
  const { t } = useI18n();
  const p = (key: string) => t(`IdeaDetailPage.progress.${key}`);
  const { job, runs } = track;
  const terminal = isTerminal(job.status);
  let note: string | null = null;
  if (job.status === "failed") note = p("jobFailedDeep");
  else if (job.status === "partial") note = detail.fullReportId ? p("jobPartial") : p("fullReportMissing");
  else if (job.status === "done" && !detail.fullReportId) note = p("fullReportMissing");

  return (
    <View style={styles.section}>
      <Heading style={styles.sectionTitle}>{terminal ? t("Mobile.idea.deepTitle") : t("IdeaDetailPage.decision.acceptedTitle")}</Heading>
      <JobStatusCard job={job} now={now} mode={mode} error={error} />
      {isReportPending(job, runs) && <Notice>{p("fullReportPending")}</Notice>}
      {note && <Notice tone={job.status === "failed" ? "error" : "info"}>{note}</Notice>}
      {detail.fullReportId && (
        <Button
          icon="document-text-outline"
          label={p("openFullReport")}
          onPress={() => router.push({ pathname: "/report/[id]", params: { id: detail.fullReportId! } })}
        />
      )}
      {!terminal && (
        <View style={styles.agents}>
          {AGENTS.map((agent) => (
            <AgentCard key={agent} agent={agent} run={runs[agent]} now={now} texts={detail.deepTexts} />
          ))}
        </View>
      )}
    </View>
  );
}

function ScanSection({ detail, track, now, mode, error, onChanged }: SectionProps & { onChanged: () => Promise<void> }) {
  const { t } = useI18n();
  const p = (key: string) => t(`IdeaDetailPage.progress.${key}`);
  const { job, runs } = track;
  const { report } = detail;
  const terminal = isTerminal(job.status);
  // Derin araştırma varsa taramanın ajan kartları kapalı başlar (ekran kısa kalsın)
  const [showAgents, setShowAgents] = useState(!detail.deep);

  let note: string | null = null;
  if (!report) {
    if (job.status === "running" && isReportPending(job, runs)) note = p("reportPending");
    else if (job.status === "failed") note = p("jobFailed");
    else if (job.status === "partial") note = p("jobPartialNoReport");
    else if (job.status === "done") note = p("reportMissing");
  } else if (job.status === "partial") note = p("jobPartial");

  return (
    <View style={styles.section}>
      <Heading style={styles.sectionTitle}>{t("Mobile.idea.scanTitle", { number: detail.versionNo ?? 1 })}</Heading>
      <JobStatusCard job={job} now={now} mode={mode} error={error} />
      {note && <Notice tone={job.status === "failed" ? "error" : "info"}>{note}</Notice>}

      {canRetryScan(detail) && <RetryScan ideaId={detail.id} onChanged={onChanged} />}

      {report && detail.comparison && detail.versionNo != null && (
        <VersionComparison base={detail.comparison} report={report} versionNo={detail.versionNo} />
      )}

      {report && <ReportWithDecision detail={detail} report={report} runs={runs} onChanged={onChanged} />}

      {terminal && report ? (
        <Button
          variant="ghost"
          icon={showAgents ? "chevron-up" : "chevron-down"}
          label={showAgents ? t("Mobile.idea.hideAgents") : t("Mobile.idea.showAgents")}
          onPress={() => setShowAgents((x) => !x)}
          accessibilityHint={p("agentsHeading")}
        />
      ) : null}
      {(showAgents || !terminal || !report) && (
        <View style={styles.agents}>
          <Heading style={styles.subTitle}>{p("agentsHeading")}</Heading>
          {AGENTS.map((agent) => (
            <AgentCard key={agent} agent={agent} run={runs[agent]} now={now} texts={report?.texts ?? {}} />
          ))}
        </View>
      )}
    </View>
  );
}

/** Ajan başına bulgu sayısı (ajan çıktısındaki findings dizisinin boyu; çıktı yoksa null) */
function findingCounts(runs: JobTrack["runs"]): Partial<Record<AgentName, number | null>> {
  return Object.fromEntries(AGENTS.map((agent) => [agent, runs[agent]?.output?.findings.length ?? null]));
}

function ReportWithDecision({
  detail,
  report,
  runs,
  onChanged,
}: {
  detail: Detail;
  report: ReportSnapshot;
  runs: JobTrack["runs"];
  onChanged: () => Promise<void>;
}) {
  const { t } = useI18n();
  const translation = useReportTranslation(report.id, report.needsTranslation, onChanged);
  if (translation.translating) {
    return (
      <Card>
        <Loading />
        <Body style={styles.center}>{t("ReportTranslation.translating")}</Body>
        <Body muted style={styles.center}>
          {t("ReportTranslation.translatingBody")}
        </Body>
      </Card>
    );
  }
  return (
    <View style={styles.section}>
      {translation.failed && (
        <View style={styles.section}>
          <Notice tone="error">{t("ReportTranslation.failed")}</Notice>
          <Button variant="secondary" label={t("ReportTranslation.retry")} onPress={translation.retry} />
        </View>
      )}
      <PreliminaryReport report={report} findings={findingCounts(runs)}>
        <DecisionArea
          ideaId={detail.id}
          reportId={report.id}
          reasons={pivotReasons(report.content)}
          view={decisionView(detail)}
          onChanged={onChanged}
        />
      </PreliminaryReport>
    </View>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, gap: space.xl, paddingBottom: space.xxl },
  head: { gap: space.xs },
  kicker: { fontFamily: fonts.medium, fontSize: 12, color: colors.brand, textTransform: "uppercase", letterSpacing: 0.5 },
  section: { gap: space.md },
  sectionTitle: { fontSize: 20, lineHeight: 28 },
  subTitle: { fontSize: 17, lineHeight: 24 },
  agents: { gap: space.md },
  center: { textAlign: "center" },
});
