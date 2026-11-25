import { StyleSheet, Text, View } from "react-native";
import Svg, { Circle } from "react-native-svg";
import { SCORE_MAX, type ScoreBand } from "@sra/agents/score";
import { useI18n } from "@/lib/i18n";
import { bandColors, colors, fonts } from "@/lib/theme";

// Puan halkası: dolu kısım = puan / 100. Puanı kod hesapladı (reports.score).
export default function ScoreRing({ score, band, size = 132 }: { score: number; band: ScoreBand; size?: number }) {
  const { t, formatNumber } = useI18n();
  const stroke = 10;
  const r = (size - stroke) / 2;
  const circumference = 2 * Math.PI * r;
  const ratio = Math.min(1, Math.max(0, score / SCORE_MAX));
  const value = formatNumber(Math.round(score));
  const center = size / 2;
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={t("Score.aria", { score: value, max: SCORE_MAX, band: t(`Score.bands.${band}`) })}
      style={{ width: size, height: size }}
    >
      <Svg width={size} height={size}>
        <Circle cx={center} cy={center} r={r} stroke={colors.line} strokeWidth={stroke} fill="none" />
        <Circle
          cx={center}
          cy={center}
          r={r}
          stroke={bandColors[band]}
          strokeWidth={stroke}
          strokeLinecap="round"
          fill="none"
          strokeDasharray={`${circumference} ${circumference}`}
          strokeDashoffset={circumference * (1 - ratio)}
          transform={`rotate(-90 ${center} ${center})`}
        />
      </Svg>
      <View style={[StyleSheet.absoluteFill, styles.center]}>
        <Text style={styles.value}>{value}</Text>
        <Text style={styles.max}>/ {SCORE_MAX}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  center: { alignItems: "center", justifyContent: "center" },
  value: { fontFamily: fonts.headingBold, fontSize: 36, lineHeight: 42, color: colors.text },
  max: { fontFamily: fonts.body, fontSize: 14, color: colors.muted },
});
