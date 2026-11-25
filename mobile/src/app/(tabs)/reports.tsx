import { useCallback } from "react";
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { router } from "expo-router";
import TabScreen from "@/components/TabScreen";
import { BandLabel, Button, EmptyState, Loading } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import type { ReportSummary } from "@/lib/report-content";
import { fetchReports } from "@/lib/reports";
import { colors, fonts, radius, space } from "@/lib/theme";
import { useLoader } from "@/lib/use-loader";

// Raporlar: ön ve detaylı raporlar, en yenisi üstte; aşağı çekince yenilenir.
export default function Reports() {
  const { t, locale, formatDate, formatNumber } = useI18n();
  const load = useCallback(() => fetchReports(locale), [locale]);
  const { data: reports, error, refreshing, refresh } = useLoader(load);

  const refreshControl = (
    <RefreshControl
      refreshing={refreshing}
      onRefresh={refresh}
      tintColor={colors.brand}
      colors={[colors.brand]}
      progressBackgroundColor={colors.surface}
      accessibilityLabel={t("Mobile.reports.refreshHint")}
    />
  );

  const renderItem = ({ item }: { item: ReportSummary }) => {
    const title = item.title ?? t("Dashboard.recent.untitled");
    const kind = t(`Dashboard.recent.kind.${item.kind}`);
    const date = formatDate(item.createdAt);
    const score =
      item.score !== null && item.band
        ? t("Score.aria", { score: formatNumber(Math.round(item.score)), max: 100, band: t(`Score.bands.${item.band}`) })
        : t("Dashboard.recent.noScore");
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={t("Mobile.reports.row", { kind, title, date, score })}
        accessibilityHint={t("Mobile.reports.open", { title })}
        onPress={() => router.push({ pathname: "/report/[id]", params: { id: item.id } })}
        style={({ pressed }) => [styles.row, pressed && styles.pressed]}
      >
        <View style={styles.rowMain}>
          <Text style={styles.kind}>{kind}</Text>
          <Text style={styles.title} numberOfLines={2}>
            {title}
          </Text>
          <Text style={styles.date}>{date}</Text>
        </View>
        <View style={styles.rowScore}>
          {item.score !== null && item.band ? (
            <>
              <Text style={styles.score}>{formatNumber(Math.round(item.score))}</Text>
              <BandLabel band={item.band} />
            </>
          ) : (
            <Text style={styles.date}>{t("Dashboard.recent.noScore")}</Text>
          )}
        </View>
        <Ionicons name="chevron-forward" size={18} color={colors.muted} accessible={false} />
      </Pressable>
    );
  };

  let body;
  if (reports === undefined && !error) body = <Loading />;
  else if (error && !reports?.length)
    body = (
      <EmptyState
        icon="cloud-offline-outline"
        title={t("AppStatus.error.title")}
        body={t("Mobile.loadError")}
        action={<Button variant="secondary" label={t("Mobile.retry")} onPress={refresh} loading={refreshing} />}
      />
    );
  else
    body = (
      <FlatList
        data={reports ?? []}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        refreshControl={refreshControl}
        contentContainerStyle={reports?.length ? styles.list : styles.emptyList}
        ItemSeparatorComponent={() => <View style={styles.gap} />}
        ListEmptyComponent={<EmptyState icon="document-text-outline" title={t("Dashboard.recent.title")} body={t("Dashboard.recent.empty")} />}
      />
    );

  return (
    <TabScreen title={t("ReportsPage.title")} description={t("ReportsPage.description")}>
      {body}
    </TabScreen>
  );
}

const styles = StyleSheet.create({
  list: { paddingHorizontal: space.lg, paddingBottom: space.xl },
  emptyList: { flexGrow: 1 },
  gap: { height: space.sm },
  row: {
    minHeight: 72,
    flexDirection: "row",
    alignItems: "center",
    gap: space.md,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  pressed: { backgroundColor: colors.surface2 },
  rowMain: { flex: 1, gap: 2 },
  kind: { fontFamily: fonts.medium, fontSize: 12, color: colors.brand, textTransform: "uppercase", letterSpacing: 0.5 },
  title: { fontFamily: fonts.semibold, fontSize: 16, lineHeight: 22, color: colors.text },
  date: { fontFamily: fonts.body, fontSize: 14, color: colors.muted },
  rowScore: { alignItems: "flex-end", gap: 2 },
  score: { fontFamily: fonts.headingBold, fontSize: 22, color: colors.text },
});
