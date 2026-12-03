import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { AgentName } from "@sra/shared";
import { runSeconds, splitDuration, summaryLines, type RunSnapshot, type RunStatus } from "../../../web/src/lib/jobs/progress.ts";
import { useI18n } from "@/lib/i18n";
import { colors, fonts, radius, space } from "@/lib/theme";

// Ajan kartı: durum (bekliyor / çalışıyor / bitti / kısmi / hata), süre,
// bulgu sayısı ve 2-3 satırlık özet. Özet metinleri ajan çıktısından aynen
// gelir (web ile aynı kural: summaryLines). Durum renkle birlikte simge ve yazıyla da gösterilir.

type IconName = keyof typeof Ionicons.glyphMap;

export const AGENT_ICONS: Record<AgentName, IconName> = {
  market: "trending-up-outline",
  competitors: "people-outline",
  patents: "document-lock-outline",
  grants: "cash-outline",
};

const STATUS_STYLE: Record<RunStatus, { icon: IconName; color: string }> = {
  waiting: { icon: "time-outline", color: colors.muted },
  running: { icon: "sync-outline", color: colors.brand },
  done: { icon: "checkmark-circle-outline", color: colors.good },
  partial: { icon: "alert-circle-outline", color: colors.medium },
  failed: { icon: "close-circle-outline", color: colors.weak },
};

export function useDuration() {
  const { t } = useI18n();
  return (seconds: number | null) => {
    if (seconds == null) return t("IdeaDetailPage.progress.noValue");
    const parts = splitDuration(seconds);
    return parts.minutes > 0
      ? t("IdeaDetailPage.progress.durationMinutes", parts)
      : t("IdeaDetailPage.progress.durationSeconds", { seconds: parts.seconds });
  };
}

export default function AgentCard({
  agent,
  run,
  now,
  texts,
}: {
  agent: AgentName;
  run: RunSnapshot | undefined;
  now: number;
  /** Ajan özetlerinin çevirileri (orijinal -> çeviri; rapordaki önbellekten) */
  texts: Record<string, string>;
}) {
  const { t } = useI18n();
  const duration = useDuration();
  const status: RunStatus = run?.status ?? "waiting";
  const style = STATUS_STYLE[status];
  const name = t(`IdeaDetailPage.progress.agents.${agent}`);
  const statusText = t(`IdeaDetailPage.progress.runStatus.${status}`);
  const output = run?.output ?? null;
  const lines = output ? summaryLines(output).map((line) => texts[line] ?? line) : [];
  const note =
    status === "failed"
      ? t("IdeaDetailPage.progress.runFailed")
      : status === "partial"
        ? t("IdeaDetailPage.progress.runPartial")
        : (status === "done" && output && output.findings.length === 0)
          ? t("IdeaDetailPage.progress.runEmpty")
          : null;

  return (
    <View accessible accessibilityLabel={t("Mobile.idea.agentCard", { agent: name, status: statusText })} style={styles.card}>
      <View style={styles.head}>
        <View style={styles.iconWrap}>
          <Ionicons name={AGENT_ICONS[agent]} size={20} color={colors.brand} />
        </View>
        <Text style={styles.name}>{name}</Text>
        <View style={styles.status}>
          <Ionicons name={style.icon} size={16} color={style.color} />
          <Text style={[styles.statusText, { color: style.color }]}>{statusText}</Text>
        </View>
      </View>
      <View style={styles.meta}>
        <Text style={styles.metaText}>
          {t("IdeaDetailPage.progress.duration")}: {duration(runSeconds(run, now))}
        </Text>
        <Text style={styles.metaText}>
          {t("IdeaDetailPage.progress.findings")}: {output ? output.findings.length : t("IdeaDetailPage.progress.noValue")}
        </Text>
      </View>
      {lines.length > 0 && (
        <View style={styles.lines}>
          {lines.map((line, i) => (
            <Text key={i} style={styles.line} numberOfLines={2}>
              • {line}
            </Text>
          ))}
        </View>
      )}
      {note && <Text style={styles.note}>{note}</Text>}
    </View>
  );
}

const styles = StyleSheet.create({
  card: { gap: space.sm, padding: space.lg, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line },
  head: { flexDirection: "row", alignItems: "center", gap: space.sm },
  iconWrap: { width: 32, height: 32, borderRadius: 16, backgroundColor: colors.surface2, alignItems: "center", justifyContent: "center" },
  name: { flex: 1, fontFamily: fonts.semibold, fontSize: 16, color: colors.text },
  status: { flexDirection: "row", alignItems: "center", gap: 4 },
  statusText: { fontFamily: fonts.medium, fontSize: 14 },
  meta: { flexDirection: "row", gap: space.lg, flexWrap: "wrap" },
  metaText: { fontFamily: fonts.body, fontSize: 14, color: colors.muted },
  lines: { gap: 2 },
  line: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.text },
  note: { fontFamily: fonts.body, fontSize: 14, color: colors.muted },
});
