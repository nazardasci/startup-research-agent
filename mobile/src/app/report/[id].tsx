import { useCallback } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams } from "expo-router";
import ScoreRing from "@/components/ScoreRing";
import { BandLabel, Body, Button, EmptyState, Heading, Loading, Notice } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import type { ReportDetail } from "@/lib/report-content";
import { fetchReport } from "@/lib/reports";
import { colors, fonts, radius, space } from "@/lib/theme";
import { useLoader } from "@/lib/use-loader";

// Basit rapor detayı: başlık, puan halkası + bant, özet. Ayrıntılı görünüm web'de.
export default function Report() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, locale, formatDate } = useI18n();
  const load = useCallback(() => fetchReport(String(id), locale), [id, locale]);
  const { data: report, error, refreshing, refresh } = useLoader<ReportDetail | null>(load);

  if (error && !report) {
    return (
      <EmptyState
        icon="cloud-offline-outline"
        title={t("AppStatus.error.title")}
        body={t("Mobile.loadError")}
        action={<Button variant="secondary" label={t("Mobile.retry")} onPress={refresh} loading={refreshing} />}
      />
    );
  }
  if (report === undefined) return <Loading />;
  if (report === null) return <EmptyState icon="search-outline" title={t("AppStatus.notFound.title")} body={t("Mobile.report.notFound")} />;

  const title = report.title ?? t("Dashboard.recent.untitled");
  return (
    <ScrollView
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.brand} colors={[colors.brand]} />}
    >
      <View style={styles.head}>
        <Text style={styles.kind}>{t(`Dashboard.recent.kind.${report.kind}`)}</Text>
        <Heading>{title}</Heading>
        <Body muted>{formatDate(report.createdAt)}</Body>
      </View>

      <View style={styles.card}>
        {report.score !== null && report.band ? (
          <>
            <ScoreRing score={report.score} band={report.band} />
            <View style={styles.scoreText}>
              <Text style={styles.label}>{t("Score.label")}</Text>
              <BandLabel band={report.band} />
            </View>
          </>
        ) : (
          <Body muted>{t("Dashboard.recent.noScore")}</Body>
        )}
      </View>

      <View style={styles.section}>
        <Heading style={styles.sectionTitle}>{t("Mobile.report.summary")}</Heading>
        {report.language && report.language !== locale && (
          <Notice>{t("Mobile.report.otherLanguage", { language: t(`Mobile.report.language.${report.language}`) })}</Notice>
        )}
        {report.summary ? (
          report.summary.split("\n\n").map((paragraph, i) => <Body key={i}>{paragraph}</Body>)
        ) : (
          <Body muted>{t("Mobile.report.noSummary")}</Body>
        )}
      </View>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, gap: space.xl, paddingBottom: space.xxl },
  head: { gap: space.xs },
  kind: { fontFamily: fonts.medium, fontSize: 12, color: colors.brand, textTransform: "uppercase", letterSpacing: 0.5 },
  card: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.xl,
    padding: space.lg,
    borderRadius: radius.lg,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  scoreText: { flex: 1, gap: space.sm },
  label: { fontFamily: fonts.medium, fontSize: 14, color: colors.muted },
  section: { gap: space.md },
  sectionTitle: { fontSize: 20, lineHeight: 28 },
});
