import { Linking, Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { SourceLink } from "../../../web/src/lib/jobs/progress.ts";
import { useI18n } from "@/lib/i18n";
import { colors, fonts, radius, space } from "@/lib/theme";

// Kaynak bağlantıları (alan adı + simge). Dokununca tarayıcıda açılır.
export function openUrl(url: string) {
  // Sadece http/https (kaynak adresleri şemada da böyle doğrulanıyor)
  if (/^https?:\/\//i.test(url)) void Linking.openURL(url).catch(() => {});
}

export function LinkChip({ link, small = false }: { link: SourceLink; small?: boolean }) {
  const { t } = useI18n();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${link.title} (${link.host})`}
      accessibilityHint={t("Mobile.common.opensBrowser")}
      onPress={() => openUrl(link.url)}
      hitSlop={6}
      style={({ pressed }) => [styles.chip, small && styles.small, pressed && styles.pressed]}
    >
      <Text numberOfLines={1} style={[styles.text, small && styles.smallText]}>
        {link.host}
      </Text>
      <Ionicons name="open-outline" size={small ? 12 : 14} color={colors.brand} accessible={false} />
    </Pressable>
  );
}

export default function SourceLinks({ links, label }: { links: SourceLink[]; label: string }) {
  if (!links.length) return null;
  return (
    <View style={styles.row} accessibilityLabel={label}>
      {links.map((link) => (
        <LinkChip key={link.url} link={link} small />
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  chip: {
    flexDirection: "row",
    alignItems: "center",
    gap: 4,
    maxWidth: 240,
    minHeight: 32,
    paddingHorizontal: space.sm,
    borderRadius: radius.pill,
    backgroundColor: colors.surface2,
  },
  small: { minHeight: 28, paddingHorizontal: 6 },
  pressed: { opacity: 0.7 },
  text: { flexShrink: 1, fontFamily: fonts.medium, fontSize: 14, color: colors.brand },
  smallText: { fontSize: 12 },
});
