import { useEffect, useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router, useLocalSearchParams } from "expo-router";
import { AGENTS, elapsedSeconds, isReportPending, isTerminal } from "../../../../web/src/lib/jobs/progress.ts";
import AgentCard, { useDuration } from "@/components/AgentCard";
import ScoreRing from "@/components/ScoreRing";
import { BandLabel, Body, Button, EmptyState, Heading, Loading, Notice } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { colors, fonts, radius, space } from "@/lib/theme";
import { useIdeaProgress } from "@/lib/use-idea-progress";

// Fikir detayı: canlı ilerleme (Realtime; koparsa 3 sn'de bir yenileme),
// 4 ajan kartı, geçen süre. Ön rapor gelince ekran kendiliğinden güncellenir:
// puan halkası + özet. Kararlar (ele / iyileştir / kabul et) Adım 2c'de.

export default function IdeaDetail() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, locale } = useI18n();
  const duration = useDuration();
  const { data, error, mode, refreshing, refresh } = useIdeaProgress(String(id), locale);
  const [now, setNow] = useState(() => Date.now());

  const running = data?.job ? !isTerminal(data.job.status) : false;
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

  const { job, runs, report } = data;
  const title = report?.texts[data.title] ?? data.title;
  const elapsed = job ? elapsedSeconds(job.started_at, job.finished_at, now) : null;
  const statusText = job ? t(`IdeaDetailPage.jobStatus.${job.status}`) : null;

  let jobNote: string | null = null;
  if (job && !report) {
    if (job.status === "running" && isReportPending(job, runs)) jobNote = t("IdeaDetailPage.progress.reportPending");
    else if (job.status === "failed") jobNote = t("IdeaDetailPage.progress.jobFailed");
    else if (job.status === "partial") jobNote = t("IdeaDetailPage.progress.jobPartialNoReport");
    else if (job.status === "done") jobNote = t("IdeaDetailPage.progress.reportMissing");
  } else if (job?.status === "partial") jobNote = t("IdeaDetailPage.progress.jobPartial");

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.brand} colors={[colors.brand]} />}
    >
      <View style={styles.head}>
        {data.versionNo != null && <Text style={styles.kicker}>{t("Mobile.idea.version", { number: data.versionNo })}</Text>}
        <Heading>{title}</Heading>
      </View>

      {!job ? (
        <Notice>{t("Mobile.idea.noJob")}</Notice>
      ) : (
        <View style={styles.statusCard} accessible accessibilityLabel={t("Mobile.idea.jobStatus", { status: statusText ?? "" })}>
          <View style={styles.statusRow}>
            <Text style={styles.label}>{t("Mobile.idea.status")}</Text>
            <Text style={styles.value}>{statusText}</Text>
          </View>
          <View style={styles.statusRow}>
            <Text style={styles.label}>{t("IdeaDetailPage.progress.elapsed")}</Text>
            <Text style={styles.value}>{elapsed == null ? t("IdeaDetailPage.progress.notStarted") : duration(elapsed)}</Text>
          </View>
          {running && (
            <View style={styles.live} accessibilityLiveRegion="polite">
              <Ionicons
                name={mode === "live" ? "radio-outline" : "refresh-outline"}
                size={14}
                color={mode === "live" ? colors.good : colors.muted}
                accessible={false}
              />
              <Text style={styles.liveText}>
                {error
                  ? t("IdeaDetailPage.progress.pollingError")
                  : mode === "live"
                    ? t("IdeaDetailPage.progress.live")
                    : mode === "polling"
                      ? t("IdeaDetailPage.progress.polling")
                      : t("Common.loading")}
              </Text>
            </View>
          )}
        </View>
      )}

      {report && (
        <View style={styles.section}>
          <Heading style={styles.sectionTitle}>{t("IdeaDetailPage.report.title")}</Heading>
          <View style={styles.reportCard}>
            <ScoreRing score={report.score} band={report.band} />
            <View style={styles.reportText}>
              <Text style={styles.label}>{t("Score.label")}</Text>
              <BandLabel band={report.band} />
            </View>
          </View>
          <Body>{report.content.summary}</Body>
          <Button
            variant="secondary"
            icon="document-text-outline"
            label={t("Mobile.idea.openReport")}
            onPress={() => router.push({ pathname: "/report/[id]", params: { id: report.id } })}
          />
          <Body muted style={styles.small}>
            {t("Mobile.idea.decisionsSoon")}
          </Body>
        </View>
      )}

      {jobNote && <Notice>{jobNote}</Notice>}

      {job && (
        <View style={styles.section}>
          <Heading style={styles.sectionTitle}>{t("IdeaDetailPage.progress.agentsHeading")}</Heading>
          {AGENTS.map((agent) => (
            <AgentCard key={agent} agent={agent} run={runs[agent]} now={now} texts={report?.texts ?? {}} />
          ))}
        </View>
      )}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, gap: space.xl, paddingBottom: space.xxl },
  head: { gap: space.xs },
  kicker: { fontFamily: fonts.medium, fontSize: 12, color: colors.brand, textTransform: "uppercase", letterSpacing: 0.5 },
  statusCard: { gap: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line },
  statusRow: { flexDirection: "row", justifyContent: "space-between", gap: space.md },
  label: { fontFamily: fonts.medium, fontSize: 14, color: colors.muted },
  value: { fontFamily: fonts.semibold, fontSize: 14, color: colors.text },
  live: { flexDirection: "row", alignItems: "center", gap: 6 },
  liveText: { fontFamily: fonts.body, fontSize: 13, color: colors.muted },
  section: { gap: space.md },
  sectionTitle: { fontSize: 20, lineHeight: 28 },
  reportCard: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xl,
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  reportText: { flex: 1, gap: space.sm },
  small: { fontSize: 14 },
});
