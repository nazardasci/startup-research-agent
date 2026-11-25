import { StyleSheet, Text, View } from "react-native";
import { scoreBand } from "@sra/agents/score";
import { bandColors, colors, fonts } from "@/lib/theme";

// Kriter puanı çubuğu (1-5), web'deki CriterionBar ile aynı: renk toplam puanla
// aynı formülün bandından gelir; değer yanında yazıyla da gösterilir.
const MAX = 5;

export default function CriterionBar({ value, label }: { value: number; label: string }) {
  const band = scoreBand(((value - 1) / (MAX - 1)) * 100);
  return (
    <View style={styles.row} accessible accessibilityLabel={label}>
      <View style={styles.track}>
        <View style={[styles.fill, { width: `${(value / MAX) * 100}%`, backgroundColor: bandColors[band] }]} />
      </View>
      <Text style={styles.label}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: 10 },
  track: { flex: 1, height: 6, minWidth: 64, borderRadius: 3, overflow: "hidden", backgroundColor: colors.surface2 },
  fill: { height: "100%", borderRadius: 3 },
  label: { fontFamily: fonts.medium, fontSize: 14, color: colors.text, fontVariant: ["tabular-nums"] },
});
