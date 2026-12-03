import { useEffect, useRef, useState } from "react";
import { ScrollView, StyleSheet, Text, useWindowDimensions, View, type NativeScrollEvent, type NativeSyntheticEvent, type ScrollViewInstance } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import Animated, {
  Easing,
  interpolate,
  useAnimatedProps,
  useAnimatedReaction,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
  type SharedValue,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import Svg, { Circle } from "react-native-svg";
import type { AgentName } from "@sra/shared";
import { scoreBand } from "@sra/agents/score";
import { BandLabel, Body, Button, Heading } from "@/components/ui";
import { useFirstRun, useI18n } from "@/lib/i18n";
import { bandColors, colors, fonts, radius, space } from "@/lib/theme";

// Tanıtım: 3 kaydırılabilir ekran (dil seçiminden sonra, girişten önce, bir kez).
//   a) Fikrini yaz: kalem bir fikir kartına satır satır yazar
//   b) Ajanlar araştırsın: dört ajan simgesi sırayla yanar
//   c) Kaynaklı raporunu al: puan 0'dan 72'ye sayar (açıkça "Örnek" yazılı)
// Her ekran ~3 sn canlandırılır, 4.5 sn sonra kendiliğinden ilerler: toplam ~13.5 sn.
// Sistemde "hareketi azalt" açıksa animasyon ve otomatik geçiş yok; son hâl gösterilir.

const SLIDES = ["write", "agents", "report"] as const;
const ADVANCE_MS = 4500;
const SAMPLE_SCORE = 72;

export default function Onboarding() {
  const { t } = useI18n();
  const { finishOnboarding } = useFirstRun();
  const reduced = useReducedMotion();
  const { width } = useWindowDimensions();
  const scroll = useRef<ScrollViewInstance>(null);
  const [index, setIndex] = useState(0);
  const last = index === SLIDES.length - 1;

  const goTo = (next: number) => {
    scroll.current?.scrollTo({ x: next * width, animated: !reduced });
    setIndex(next);
  };

  // Kendiliğinden ilerleme (kullanıcı kaydırırsa sayaç yeniden başlar)
  useEffect(() => {
    if (reduced || last) return;
    const timer = setTimeout(() => {
      scroll.current?.scrollTo({ x: (index + 1) * width, animated: true });
      setIndex(index + 1);
    }, ADVANCE_MS);
    return () => clearTimeout(timer);
  }, [index, last, reduced, width]);

  function onScrollEnd(event: NativeSyntheticEvent<NativeScrollEvent>) {
    const next = Math.round(event.nativeEvent.contentOffset.x / width);
    if (next !== index) setIndex(next);
  }

  return (
    <SafeAreaView style={styles.safe}>
      <View style={styles.top}>
        <Text style={styles.counter} accessibilityLiveRegion="polite">
          {t("Mobile.onboarding.progress", { current: index + 1, total: SLIDES.length })}
        </Text>
        {!last && <Button variant="ghost" label={t("Mobile.onboarding.skip")} onPress={finishOnboarding} style={styles.skip} />}
      </View>

      <ScrollView
        ref={scroll}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={onScrollEnd}
        style={styles.pager}
      >
        {SLIDES.map((slide, i) => (
          <View key={slide} style={[styles.slide, { width }]} accessibilityElementsHidden={i !== index} importantForAccessibility={i === index ? "auto" : "no-hide-descendants"}>
            <View style={styles.stage}>
              {slide === "write" && <WriteScene active={i === index} reduced={reduced} />}
              {slide === "agents" && <AgentsScene active={i === index} reduced={reduced} />}
              {slide === "report" && <ScoreScene active={i === index} reduced={reduced} />}
            </View>
            <View style={styles.copy}>
              <Heading style={styles.title}>{t(`Mobile.onboarding.${slide}.title`)}</Heading>
              <Body muted style={styles.center}>
                {t(`Mobile.onboarding.${slide}.body`)}
              </Body>
            </View>
          </View>
        ))}
      </ScrollView>

      <View style={styles.bottom}>
        <View style={styles.dots} accessible={false}>
          {SLIDES.map((slide, i) => (
            <View key={slide} style={[styles.dot, i === index && styles.dotActive]} />
          ))}
        </View>
        {last ? (
          <Button label={t("Mobile.onboarding.start")} icon="arrow-forward" onPress={finishOnboarding} />
        ) : (
          <Button variant="secondary" label={t("Mobile.onboarding.next")} onPress={() => goTo(index + 1)} />
        )}
      </View>
    </SafeAreaView>
  );
}

type SceneProps = { active: boolean; reduced: boolean };

/** Ekran görünür olunca 0'dan hedefe; hareket azaltılmışsa doğrudan hedef */
function useSceneProgress({ active, reduced }: SceneProps, target: number, duration: number) {
  const progress = useSharedValue(reduced ? target : 0);
  useEffect(() => {
    if (reduced) {
      progress.value = target;
      return;
    }
    if (!active) return;
    progress.value = 0;
    progress.value = withDelay(300, withTiming(target, { duration, easing: Easing.inOut(Easing.quad) }));
  }, [active, reduced, target, duration, progress]);
  return progress;
}

// ---------- a) Fikrini yaz ----------

const CARD_WIDTH = 248;
const LINE_WIDTHS = [184, 152, 112];
const LINE_GAP = 22;

function WriteScene(props: SceneProps) {
  const progress = useSceneProgress(props, LINE_WIDTHS.length, 2700);
  const pen = useAnimatedStyle(() => {
    const row = Math.min(Math.floor(progress.value), LINE_WIDTHS.length - 1);
    const within = Math.min(1, progress.value - row);
    return {
      transform: [{ translateX: within * LINE_WIDTHS[row] }, { translateY: row * LINE_GAP }],
      opacity: progress.value >= LINE_WIDTHS.length ? 0 : 1,
    };
  });
  return (
    <View style={styles.ideaCard} accessible={false}>
      <View style={styles.ideaHead}>
        <Ionicons name="bulb" size={18} color={colors.brand} />
        <View style={styles.ideaTitle} />
      </View>
      <View style={styles.lines}>
        {LINE_WIDTHS.map((w, i) => (
          <WrittenLine key={i} index={i} width={w} progress={progress} />
        ))}
        <Animated.View style={[styles.pen, pen]}>
          <Ionicons name="pencil" size={22} color={colors.text} />
        </Animated.View>
      </View>
    </View>
  );
}

function WrittenLine({ index, width, progress }: { index: number; width: number; progress: SharedValue<number> }) {
  const style = useAnimatedStyle(() => ({ width: Math.max(0, Math.min(1, progress.value - index)) * width }));
  return (
    <View style={[styles.lineTrack, { width }]}>
      <Animated.View style={[styles.lineInk, style]} />
    </View>
  );
}

// ---------- b) Ajanlar araştırsın ----------

const AGENTS: { name: AgentName; icon: keyof typeof Ionicons.glyphMap }[] = [
  { name: "market", icon: "trending-up" },
  { name: "competitors", icon: "people" },
  { name: "patents", icon: "document-lock" },
  { name: "grants", icon: "cash" },
];

function AgentsScene(props: SceneProps) {
  const progress = useSceneProgress(props, AGENTS.length, 2800);
  return (
    <View style={styles.agentGrid} accessible={false}>
      {AGENTS.map((agent, i) => (
        <AgentLamp key={agent.name} index={i} agent={agent} progress={progress} />
      ))}
    </View>
  );
}

function AgentLamp({ index, agent, progress }: { index: number; agent: (typeof AGENTS)[number]; progress: SharedValue<number> }) {
  const { t } = useI18n();
  const lit = useAnimatedStyle(() => {
    const on = Math.max(0, Math.min(1, progress.value - index));
    return { opacity: on, transform: [{ scale: interpolate(on, [0, 0.6, 1], [0.85, 1.08, 1]) }] };
  });
  return (
    <View style={styles.agent}>
      <View style={styles.lamp}>
        <Ionicons name={agent.icon} size={28} color={colors.muted} />
        <Animated.View style={[StyleSheet.absoluteFill, styles.lampOn, lit]}>
          <Ionicons name={agent.icon} size={28} color={colors.onBrand} />
        </Animated.View>
      </View>
      <Text style={styles.agentName}>{t(`IdeaDetailPage.progress.agents.${agent.name}`)}</Text>
    </View>
  );
}

// ---------- c) Kaynaklı raporunu al ----------

const AnimatedCircle = Animated.createAnimatedComponent(Circle);
const RING = 148;
const STROKE = 12;
const R = (RING - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * R;

function ScoreScene(props: SceneProps) {
  const { t, formatNumber } = useI18n();
  const progress = useSceneProgress(props, SAMPLE_SCORE, 2400);
  const [shown, setShown] = useState(props.reduced ? SAMPLE_SCORE : 0);
  useAnimatedReaction(
    () => Math.round(progress.value),
    (value, previous) => {
      if (value !== previous) scheduleOnRN(setShown, value);
    },
  );
  const ring = useAnimatedProps(() => ({ strokeDashoffset: CIRCUMFERENCE * (1 - progress.value / 100) }));
  const band = scoreBand(SAMPLE_SCORE);
  return (
    <View style={styles.scoreCard} accessible accessibilityLabel={t("Score.aria", { score: SAMPLE_SCORE, max: 100, band: t(`Score.bands.${band}`) })}>
      <Text style={styles.example}>{t("Mobile.onboarding.example")}</Text>
      <View style={{ width: RING, height: RING }}>
        <Svg width={RING} height={RING}>
          <Circle cx={RING / 2} cy={RING / 2} r={R} stroke={colors.line} strokeWidth={STROKE} fill="none" />
          <AnimatedCircle
            cx={RING / 2}
            cy={RING / 2}
            r={R}
            stroke={bandColors[band]}
            strokeWidth={STROKE}
            strokeLinecap="round"
            fill="none"
            strokeDasharray={`${CIRCUMFERENCE} ${CIRCUMFERENCE}`}
            animatedProps={ring}
            transform={`rotate(-90 ${RING / 2} ${RING / 2})`}
          />
        </Svg>
        <View style={[StyleSheet.absoluteFill, styles.centerBox]}>
          <Text style={styles.scoreValue}>{formatNumber(shown)}</Text>
          <Text style={styles.scoreMax}>/ 100</Text>
        </View>
      </View>
      <Text style={styles.scoreLabel}>{t("Score.label")}</Text>
      <BandLabel band={band} />
    </View>
  );
}

const styles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: colors.bg },
  top: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: space.lg, minHeight: 56 },
  counter: { fontFamily: fonts.medium, fontSize: 14, color: colors.muted, fontVariant: ["tabular-nums"] },
  skip: { paddingHorizontal: space.lg },
  pager: { flex: 1 },
  slide: { flex: 1, paddingHorizontal: space.xl, justifyContent: "center", gap: space.xxl },
  stage: { height: 260, alignItems: "center", justifyContent: "center" },
  copy: { gap: space.md, alignItems: "center" },
  title: { fontSize: 28, lineHeight: 36, textAlign: "center" },
  center: { textAlign: "center" },
  bottom: { padding: space.xl, gap: space.lg },
  dots: { flexDirection: "row", justifyContent: "center", gap: space.sm },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: colors.line },
  dotActive: { width: 24, backgroundColor: colors.brand },

  ideaCard: { width: CARD_WIDTH, padding: space.xl, gap: space.lg, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line },
  ideaHead: { flexDirection: "row", alignItems: "center", gap: space.sm },
  ideaTitle: { width: 96, height: 12, borderRadius: 6, backgroundColor: colors.text, opacity: 0.85 },
  lines: { gap: LINE_GAP - 8 },
  lineTrack: { height: 8, borderRadius: 4, backgroundColor: colors.surface2, overflow: "hidden" },
  lineInk: { height: "100%", borderRadius: 4, backgroundColor: colors.brand },
  pen: { position: "absolute", left: -4, top: -20 },

  agentGrid: { flexDirection: "row", flexWrap: "wrap", width: 260, justifyContent: "center", gap: space.lg },
  agent: { width: 110, alignItems: "center", gap: space.sm },
  lamp: { width: 72, height: 72, borderRadius: 36, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line },
  lampOn: { borderRadius: 36, alignItems: "center", justifyContent: "center", backgroundColor: colors.brand },
  agentName: { fontFamily: fonts.medium, fontSize: 14, color: colors.text },

  scoreCard: { alignItems: "center", gap: space.sm, paddingVertical: space.lg, paddingHorizontal: space.xxl, borderRadius: radius.lg, backgroundColor: colors.surface },
  example: { fontFamily: fonts.medium, fontSize: 12, color: colors.muted, textTransform: "uppercase", letterSpacing: 1 },
  centerBox: { alignItems: "center", justifyContent: "center" },
  scoreValue: { fontFamily: fonts.headingBold, fontSize: 40, lineHeight: 46, color: colors.text, fontVariant: ["tabular-nums"] },
  scoreMax: { fontFamily: fonts.body, fontSize: 14, color: colors.muted },
  scoreLabel: { fontFamily: fonts.medium, fontSize: 14, color: colors.muted },
});
