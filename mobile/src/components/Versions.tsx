import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { ReportFlag } from "@sra/shared";
import { compareReports, definitionChanges, DEFINITION_FIELDS } from "../../../web/src/lib/ideas/versions.ts";
import { isTerminal, type ReportSnapshot } from "../../../web/src/lib/jobs/progress.ts";
import { Card, Label, Tag } from "@/components/Section";
import { BandLabel, Body, Heading } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import type { ComparisonBase, VersionView } from "@/lib/idea-detail";
import { colors, fonts, radius, space, TOUCH } from "@/lib/theme";

// Sürüm geçmişi (v1 / v2 / v3 sekmeleri) ve "v1 → v2" karşılaştırma kartı.
// Mantık web ile aynı dosyadan (web/src/lib/ideas/versions.ts); sayılar iki
// raporun kod tarafından hesaplanan puanları ve farkları.

export function VersionTabs({ versions }: { versions: VersionView[] }) {
  const { t, formatNumber, formatDate } = useI18n();
  const v = (key: string, params?: Record<string, string | number>) => t(`IdeaDetailPage.versions.${key}`, params);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showDefinition, setShowDefinition] = useState(false);
  // Yeni sürüm gelince, kullanıcı seçim yapmadıysa son sürüm açık kalır
  const active = versions.find((x) => x.id === selectedId) ?? versions.at(-1);
  if (!active) return null;

  const status = (version: VersionView) => {
    if (version.score != null) return null;
    return version.jobStatus && !isTerminal(version.jobStatus) ? v("scanning") : v("noReport");
  };

  return (
    <Card>
      <Heading style={styles.title}>{v("title")}</Heading>
      <View accessibilityRole="tablist" accessibilityLabel={v("tabs")} style={styles.tabs}>
        {versions.map((version) => {
          const selected = version.id === active.id;
          return (
            <Pressable
              key={version.id}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              onPress={() => {
                setSelectedId(version.id);
                setShowDefinition(false);
              }}
              style={({ pressed }) => [styles.tab, selected && styles.tabSelected, pressed && styles.pressed]}
            >
              <Text style={[styles.tabText, selected && styles.tabTextSelected]}>{v("tab", { number: version.versionNo })}</Text>
              <Text style={styles.tabScore}>{version.score != null ? formatNumber(version.score) : "–"}</Text>
            </Pressable>
          );
        })}
      </View>

      <View style={styles.grid}>
        <View style={styles.cell}>
          <Label>{v("score")}</Label>
          <Text style={styles.value}>{active.score != null ? formatNumber(active.score) : (status(active) ?? v("noScore"))}</Text>
        </View>
        <View style={styles.cell}>
          <Label>{v("band")}</Label>
          {active.band ? <BandLabel band={active.band} /> : <Text style={styles.value}>{v("noBand")}</Text>}
        </View>
        <View style={styles.cell}>
          <Label>{v("decision")}</Label>
          <Text style={styles.value}>{active.decision ? v(`choice.${active.decision.choice}`) : v("noDecision")}</Text>
        </View>
        <View style={styles.cell}>
          <Label>{v("date")}</Label>
          <Text style={styles.value}>{formatDate(active.createdAt)}</Text>
        </View>
      </View>

      {active.decision?.note && (
        <View style={styles.block}>
          <Label>{v("change")}</Label>
          <Body>{active.decision.note}</Body>
        </View>
      )}

      {active.definition ? (
        <View style={styles.block}>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ expanded: showDefinition }}
            onPress={() => setShowDefinition((x) => !x)}
            style={styles.toggle}
          >
            <Ionicons name={showDefinition ? "chevron-down" : "chevron-forward"} size={16} color={colors.brand} accessible={false} />
            <Text style={styles.toggleText}>{v("definition")}</Text>
          </Pressable>
          {showDefinition &&
            DEFINITION_FIELDS.map((field) => {
              const value = active.definition?.[field];
              return (
                <View key={field} style={styles.field}>
                  <Label>{t(`IdeaFlow.fields.${field}`)}</Label>
                  <Body style={!value ? styles.muted : undefined}>
                    {!value ? v("empty") : field === "stage" ? t(`IdeaFlow.stages.${value}`) : value}
                  </Body>
                </View>
              );
            })}
        </View>
      ) : (
        <Body muted style={styles.small}>
          {v("noDefinition")}
        </Body>
      )}
    </Card>
  );
}

function Delta({ value }: { value: number }) {
  const { t, formatNumber } = useI18n();
  if (value === 0) {
    return (
      <View style={styles.delta}>
        <Ionicons name="remove" size={14} color={colors.muted} accessible={false} />
        <Text style={[styles.deltaText, { color: colors.muted }]}>{t("IdeaDetailPage.compare.same")}</Text>
      </View>
    );
  }
  const up = value > 0;
  // signDisplay her motorda yok; işaret elle eklenir
  const label = `${up ? "+" : ""}${formatNumber(value)}`;
  const color = up ? colors.good : colors.weak;
  return (
    <View style={styles.delta}>
      <Ionicons name={up ? "arrow-up" : "arrow-down"} size={14} color={color} accessible={false} />
      <Text style={[styles.deltaText, { color }]}>{t(`IdeaDetailPage.compare.${up ? "up" : "down"}`, { value: label })}</Text>
    </View>
  );
}

function FlagList({ title, flags }: { title: string; flags: ReportFlag[] }) {
  const { t } = useI18n();
  return (
    <View style={styles.block}>
      <Label>{title}</Label>
      <View style={styles.wrap}>
        {flags.map((flag) => (
          <Tag key={flag} color={colors.text} icon={<Ionicons name="flag-outline" size={13} color={colors.medium} accessible={false} />}>
            {t(`IdeaDetailPage.report.flag.${flag}`)}
          </Tag>
        ))}
      </View>
    </View>
  );
}

export function VersionComparison({ base, report, versionNo }: { base: ComparisonBase; report: ReportSnapshot; versionNo: number }) {
  const { t, formatNumber } = useI18n();
  const c = (key: string, params?: Record<string, string | number>) => t(`IdeaDetailPage.compare.${key}`, params);
  const [showChanges, setShowChanges] = useState(false);
  const result = compareReports(base, report);
  const changes = base.definition && base.nextDefinition ? definitionChanges(base.definition, base.nextDefinition) : [];
  const uneven = base.missingAgents.length > 0 || report.content.missing_agents.length > 0;
  const fieldValue = (field: string, value: string | null) => (!value ? c("empty") : field === "stage" ? t(`IdeaFlow.stages.${value}`) : value);

  return (
    <Card>
      <Heading style={styles.title}>{c("title", { from: base.versionNo, to: versionNo })}</Heading>
      <View style={styles.total}>
        <Label>{c("total")}</Label>
        <View style={styles.totalRow}>
          <Text style={styles.totalValue} accessibilityLabel={`${formatNumber(result.from)} → ${formatNumber(result.to)}`}>
            {formatNumber(result.from)} → {formatNumber(result.to)}
          </Text>
          <Delta value={result.delta} />
        </View>
      </View>
      {uneven && (
        <Body muted style={styles.small}>
          {c("evidenceNote")}
        </Body>
      )}
      {base.change && (
        <View style={styles.block}>
          <Label>{c("pivot")}</Label>
          <Body>{base.change}</Body>
        </View>
      )}
      <View style={styles.block}>
        <Label>{c("criteria")}</Label>
        {result.criteria.map((row) => (
          <View key={row.criterion} style={styles.criterion}>
            <Text style={styles.criterionName}>{t(`IdeaDetailPage.report.criterion.${row.criterion}`)}</Text>
            <Text style={styles.criterionValue}>
              {row.from} → {row.to}
            </Text>
            <Delta value={row.delta} />
          </View>
        ))}
      </View>
      {result.flagsAdded.length > 0 && <FlagList title={c("flagsAdded")} flags={result.flagsAdded} />}
      {result.flagsRemoved.length > 0 && <FlagList title={c("flagsRemoved")} flags={result.flagsRemoved} />}
      {result.flagsAdded.length === 0 && result.flagsRemoved.length === 0 && (
        <Body muted style={styles.small}>
          {c("noFlagChange")}
        </Body>
      )}
      <View style={styles.block}>
        <Pressable accessibilityRole="button" accessibilityState={{ expanded: showChanges }} onPress={() => setShowChanges((x) => !x)} style={styles.toggle}>
          <Ionicons name={showChanges ? "chevron-down" : "chevron-forward"} size={16} color={colors.brand} accessible={false} />
          <Text style={styles.toggleText}>
            {c("changes")} ({changes.length})
          </Text>
        </Pressable>
        {showChanges &&
          (changes.length ? (
            changes.map((change) => (
              <View key={change.field} style={styles.field}>
                <Label>{t(`IdeaFlow.fields.${change.field}`)}</Label>
                <Text style={styles.before}>
                  {c("before")}: {fieldValue(change.field, change.from)}
                </Text>
                <Text style={styles.after}>
                  {c("after")}: {fieldValue(change.field, change.to)}
                </Text>
              </View>
            ))
          ) : (
            <Body muted style={styles.small}>
              {c("noChanges")}
            </Body>
          ))}
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 20, lineHeight: 28 },
  tabs: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  tab: {
    minHeight: TOUCH,
    minWidth: 64,
    paddingHorizontal: space.md,
    paddingVertical: 6,
    borderRadius: radius.pill,
    borderWidth: 1,
    borderColor: colors.line,
    backgroundColor: colors.surface2,
    alignItems: "center",
    justifyContent: "center",
  },
  tabSelected: { borderColor: colors.brand, borderWidth: 2 },
  pressed: { opacity: 0.8 },
  tabText: { fontFamily: fonts.semibold, fontSize: 15, color: colors.muted },
  tabTextSelected: { color: colors.text },
  tabScore: { fontFamily: fonts.body, fontSize: 12, color: colors.muted, fontVariant: ["tabular-nums"] },
  grid: { flexDirection: "row", flexWrap: "wrap", rowGap: space.md },
  cell: { width: "50%", gap: 4, paddingRight: space.sm },
  value: { fontFamily: fonts.semibold, fontSize: 15, color: colors.text },
  block: { gap: space.sm },
  small: { fontSize: 14, lineHeight: 20 },
  muted: { color: colors.muted },
  toggle: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: TOUCH },
  toggleText: { fontFamily: fonts.semibold, fontSize: 15, color: colors.brand },
  field: { gap: 2, paddingVertical: 6, borderTopWidth: 1, borderTopColor: colors.line },
  delta: { flexDirection: "row", alignItems: "center", gap: 4 },
  deltaText: { fontFamily: fonts.medium, fontSize: 14 },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  total: { gap: 4, paddingBottom: space.md, borderBottomWidth: 1, borderBottomColor: colors.line },
  totalRow: { flexDirection: "row", alignItems: "center", flexWrap: "wrap", gap: space.md },
  totalValue: { fontFamily: fonts.headingBold, fontSize: 26, color: colors.text, fontVariant: ["tabular-nums"] },
  criterion: {
    flexDirection: "row",
    alignItems: "center",
    flexWrap: "wrap",
    gap: space.md,
    paddingVertical: 6,
    borderTopWidth: 1,
    borderTopColor: colors.line,
  },
  criterionName: { flex: 1, minWidth: 120, fontFamily: fonts.body, fontSize: 15, color: colors.text },
  criterionValue: { fontFamily: fonts.medium, fontSize: 14, color: colors.text, fontVariant: ["tabular-nums"] },
  before: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.muted },
  after: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.text },
});
