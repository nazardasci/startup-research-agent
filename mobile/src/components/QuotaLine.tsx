import { StyleSheet, Text } from "react-native";
import type { QuotaView } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { colors, fonts } from "@/lib/theme";

// "Bugün kalan: 2 tarama, 1 derin araştırma" (web'deki QuotaSummary ile aynı metin).
// quota null ise (okunamadı) hiçbir şey gösterilmez; asıl kontrol sunucuda.

export default function QuotaLine({ quota }: { quota: QuotaView | null | undefined }) {
  const { t } = useI18n();
  if (!quota) return null;
  const empty = !quota.unlimited && (quota.systemBusy || quota.scan.remaining === 0);
  const text = quota.unlimited
    ? t("Quota.unlimited")
    : quota.systemBusy
      ? t("Quota.systemBusy")
      : t("Quota.remaining", { scan: quota.scan.remaining, deep: quota.deep.remaining });
  return (
    <Text accessibilityLiveRegion="polite" style={[styles.text, empty && styles.empty]}>
      {text}
    </Text>
  );
}

const styles = StyleSheet.create({
  text: { color: colors.muted, fontFamily: fonts.body, fontSize: 14 },
  empty: { color: colors.danger },
});
