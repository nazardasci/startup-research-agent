import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { SCORE_WEIGHTS } from "@sra/agents/score";
import { linksForIds, type ReportSnapshot } from "../../../web/src/lib/jobs/progress.ts";
import CriterionBar from "@/components/CriterionBar";
import ScoreRing from "@/components/ScoreRing";
import { Card, Label, Tag } from "@/components/Section";
import SourceLinks, { LinkChip } from "@/components/SourceLinks";
import { BandLabel, Body, Heading } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { colors, fonts, space } from "@/lib/theme";

// Ön rapor (web'deki PreliminaryReportCard ile aynı içerik): puan halkası ve
// bant (renk + yazı), öneri ve gerekçe, özet, bayraklar, ilk rakipler, kriter
// dökümü (puan/5 çubuğu, ağırlık, tek satır gerekçe, kaynak linkleri).
// Toplam puanı kod hesapladı; metinler rapordan aynen, yeni sayı yok.
// children: karar alanı.

export function percentLabel(weight: number, locale: string) {
  const value = Math.round(weight * 100);
  return locale === "tr" ? `%${value}` : `${value}%`;
}

export default function PreliminaryReport({ report, children }: { report: ReportSnapshot; children?: ReactNode }) {
  const { t, locale } = useI18n();
  const { content } = report;
  const r = (key: string, params?: Record<string, string | number>) => t(`IdeaDetailPage.report.${key}`, params);

  return (
    <Card>
      <Heading style={styles.title}>{r("title")}</Heading>

      <View style={styles.hero}>
        <ScoreRing score={report.score} band={report.band} size={112} />
        <View style={styles.heroText}>
          <Label>{t("Score.label")}</Label>
          <BandLabel band={report.band} />
          <Text style={styles.recommendation}>
            {r("recommendation")}: <Text style={styles.strong}>{r(`choice.${content.recommendation}`)}</Text>
          </Text>
        </View>
      </View>
      <Body>{content.recommendation_rationale}</Body>

      <View style={styles.block}>
        <Label>{r("summary")}</Label>
        <Body>{content.summary}</Body>
        {content.missing_agents.length > 0 && (
          <Body muted style={styles.small}>
            {r("missingAgents", { agents: content.missing_agents.map((a) => r(`agents.${a}`)).join(", ") })}
          </Body>
        )}
      </View>

      <View style={styles.block}>
        <Label>{r("flags")}</Label>
        {content.flags.length ? (
          <View style={styles.wrap}>
            {content.flags.map((flag) => (
              <Tag key={flag} color={colors.text} icon={<Ionicons name="flag-outline" size={13} color={colors.medium} accessible={false} />}>
                {r(`flag.${flag}`)}
              </Tag>
            ))}
          </View>
        ) : (
          <Body muted style={styles.small}>
            {r("noFlags")}
          </Body>
        )}
      </View>

      {content.competitors.length > 0 && (
        <View style={styles.block}>
          <Label>{r("competitors")}</Label>
          <View style={styles.wrap}>
            {content.competitors.map((c) => (
              <LinkChip key={c.name} link={{ url: c.url, title: c.name, host: c.name }} />
            ))}
          </View>
        </View>
      )}

      <View style={styles.block}>
        <Label>{r("criteria")}</Label>
        {content.scores.map((score) => (
          <View key={score.criterion} style={styles.criterion}>
            <View style={styles.criterionHead}>
              <Text style={styles.criterionName}>{r(`criterion.${score.criterion}`)}</Text>
              <Text style={styles.weight}>{r("weight", { weight: percentLabel(SCORE_WEIGHTS[score.criterion], locale) })}</Text>
            </View>
            <CriterionBar value={score.value} label={r("criterionValue", { value: score.value, max: 5 })} />
            <Rationale text={score.rationale} />
            <SourceLinks links={linksForIds(content.sources, score.source_ids)} label={r("sources")} />
          </View>
        ))}
      </View>

      <Body muted style={styles.small}>
        {r("scoreNote")}
      </Body>
      {children}
    </Card>
  );
}

/** Tek satır gerekçe; dokununca tamamı açılır */
function Rationale({ text }: { text: string }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      accessibilityHint={t(open ? "Mobile.common.collapse" : "Mobile.common.expand")}
      onPress={() => setOpen((v) => !v)}
    >
      <Text style={styles.rationale} numberOfLines={open ? undefined : 1}>
        {text}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  title: { fontSize: 20, lineHeight: 28 },
  hero: { flexDirection: "row", alignItems: "center", gap: space.lg },
  heroText: { flex: 1, gap: space.sm },
  recommendation: { fontFamily: fonts.body, fontSize: 15, color: colors.muted },
  strong: { fontFamily: fonts.heading, fontSize: 16, color: colors.text },
  block: { gap: space.sm },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  small: { fontSize: 14, lineHeight: 20 },
  criterion: { gap: 6, paddingVertical: space.sm, borderTopWidth: 1, borderTopColor: colors.line },
  criterionHead: { flexDirection: "row", justifyContent: "space-between", gap: space.md },
  criterionName: { flex: 1, fontFamily: fonts.semibold, fontSize: 15, color: colors.text },
  weight: { fontFamily: fonts.body, fontSize: 13, color: colors.muted, fontVariant: ["tabular-nums"] },
  rationale: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.text },
});
