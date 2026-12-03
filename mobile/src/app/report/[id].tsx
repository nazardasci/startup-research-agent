import { useCallback, useEffect, useState } from "react";
import { RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { router, useLocalSearchParams } from "expo-router";
import PreliminaryReport from "@/components/PreliminaryReport";
import FullReportView from "@/components/report/FullReportView";
import { Card } from "@/components/Section";
import { Body, Button, EmptyState, Heading, Loading, Notice } from "@/components/ui";
import type { ReportScreenData } from "@/lib/full-report";
import { useI18n } from "@/lib/i18n";
import { fetchFindingCounts, fetchReportScreen, type FindingCounts } from "@/lib/reports";
import { colors, fonts, space } from "@/lib/theme";
import { useLoader } from "@/lib/use-loader";
import { useReportTranslation } from "@/lib/use-report-translation";

// Rapor ekranı: detaylı rapor tam görünümde (içindekiler, bölümler, PDF,
// paylaşım); ön rapor puan, kriter dökümü ve "Fikre git" ile. Rapor arayüz
// dilinde değilse web'in çeviri API'si çağrılır, bu sırada "çevriliyor" durumu.

export default function Report() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { t, locale } = useI18n();
  const load = useCallback(() => fetchReportScreen(String(id), locale), [id, locale]);
  const { data, error, refreshing, refresh } = useLoader<ReportScreenData | null>(load);
  const translation = useReportTranslation(data?.report.id ?? null, data?.report.needsTranslation ?? false, refresh);
  // Ön raporda ajan satırları için bulgu sayıları (ajan çıktılarından)
  const jobId = data?.kind === "preliminary" ? data.report.job_id : null;
  const [findings, setFindings] = useState<FindingCounts>({});
  useEffect(() => {
    if (!jobId) return;
    let active = true;
    void fetchFindingCounts(jobId).then((counts) => {
      if (active) setFindings(counts);
    });
    return () => {
      active = false;
    };
  }, [jobId]);

  if (error && !data) {
    return (
      <EmptyState
        icon="cloud-offline-outline"
        title={t("AppStatus.error.title")}
        body={t("Mobile.loadError")}
        action={<Button variant="secondary" label={t("Mobile.retry")} onPress={refresh} loading={refreshing} />}
      />
    );
  }
  if (data === undefined) return <Loading />;
  if (data === null) return <EmptyState icon="search-outline" title={t("AppStatus.notFound.title")} body={t("Mobile.report.notFound")} />;

  if (translation.translating) {
    return (
      <View style={styles.translating} accessibilityLiveRegion="polite">
        <Loading />
        <Heading style={styles.center}>{t("ReportTranslation.translating")}</Heading>
        <Body muted style={styles.center}>
          {t("ReportTranslation.translatingBody")}
        </Body>
      </View>
    );
  }

  const failed = translation.failed && (
    <View style={styles.failed}>
      <Notice tone="error">{t("ReportTranslation.failed")}</Notice>
      <Button variant="secondary" label={t("ReportTranslation.retry")} onPress={translation.retry} />
    </View>
  );

  if (data.kind === "full") {
    return (
      <View style={styles.flex}>
        {failed}
        <FullReportView report={data.report} refreshing={refreshing} onRefresh={refresh} />
      </View>
    );
  }

  return (
    <ScrollView
      contentContainerStyle={styles.content}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={colors.brand} colors={[colors.brand]} />}
    >
      {failed}
      <View style={styles.head}>
        <Text style={styles.kind}>{t("Dashboard.recent.kind.preliminary")}</Text>
        <Heading>{data.ideaTitle || t("Dashboard.recent.untitled")}</Heading>
      </View>
      <PreliminaryReport report={data.report} findings={findings}>
        <Card style={styles.next}>
          <Body muted style={styles.small}>
            {t("Mobile.report.decideOnIdea")}
          </Body>
          <Button
            variant="secondary"
            icon="bulb-outline"
            label={t("Mobile.report.openIdea")}
            onPress={() => router.push({ pathname: "/idea/[id]", params: { id: data.ideaId } })}
          />
        </Card>
      </PreliminaryReport>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  content: { padding: space.lg, gap: space.xl, paddingBottom: space.xxl },
  head: { gap: space.xs },
  kind: { fontFamily: fonts.medium, fontSize: 12, color: colors.brand, textTransform: "uppercase", letterSpacing: 0.5 },
  translating: { flex: 1, justifyContent: "center", padding: space.xl, gap: space.md },
  center: { textAlign: "center" },
  failed: { gap: space.sm, padding: space.lg, paddingBottom: 0 },
  next: { padding: space.md, backgroundColor: colors.surface2 },
  small: { fontSize: 14, lineHeight: 20 },
});
