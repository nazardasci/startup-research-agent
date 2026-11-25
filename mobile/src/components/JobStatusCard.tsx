import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { elapsedSeconds, isTerminal, type JobSnapshot } from "../../../web/src/lib/jobs/progress.ts";
import { useDuration } from "@/components/AgentCard";
import { useI18n } from "@/lib/i18n";
import { colors, fonts, radius, space } from "@/lib/theme";
import type { LiveMode } from "@/lib/use-idea-progress";

// İşin durumu, geçen süre ve canlı bağlantı göstergesi (tarama ve derin araştırma)
export default function JobStatusCard({ job, now, mode, error }: { job: JobSnapshot; now: number; mode: LiveMode; error: boolean }) {
  const { t } = useI18n();
  const duration = useDuration();
  const running = !isTerminal(job.status);
  const elapsed = elapsedSeconds(job.started_at, job.finished_at, now);
  const statusText = t(`IdeaDetailPage.jobStatus.${job.status}`);
  return (
    <View style={styles.card} accessible accessibilityLabel={t("Mobile.idea.jobStatus", { status: statusText })}>
      <View style={styles.row}>
        <Text style={styles.label}>{t("Mobile.idea.status")}</Text>
        <Text style={styles.value}>{statusText}</Text>
      </View>
      <View style={styles.row}>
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
  );
}

const styles = StyleSheet.create({
  card: { gap: space.sm, padding: space.md, borderRadius: radius.md, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line },
  row: { flexDirection: "row", justifyContent: "space-between", gap: space.md },
  label: { fontFamily: fonts.medium, fontSize: 14, color: colors.muted },
  value: { fontFamily: fonts.semibold, fontSize: 14, color: colors.text },
  live: { flexDirection: "row", alignItems: "center", gap: 6 },
  liveText: { fontFamily: fonts.body, fontSize: 13, color: colors.muted },
});
