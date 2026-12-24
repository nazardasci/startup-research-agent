import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { reportWeights } from "@sra/agents/score";
import type { AgentName } from "@sra/shared";
import { linksForIds, type ReportSnapshot } from "../../../web/src/lib/jobs/progress.ts";
import { AGENT_ICONS } from "@/components/AgentCard";
import CriterionBar from "@/components/CriterionBar";
import ScoreRing from "@/components/ScoreRing";
import { Card, Label, Tag } from "@/components/Section";
import SourceLinks, { LinkChip } from "@/components/SourceLinks";
import { BandLabel, Body, Heading } from "@/components/ui";
import { useI18n } from "@/lib/i18n";
import { colors, fonts, radius, space } from "@/lib/theme";

// Ön rapor (web'deki PreliminaryReportCard ile aynı içerik), mobil düzen:
//   1. Büyük fizibilite puanı kartı: halka, bant (renk + yazı), öneri ve gerekçe
//   2. Ajan satırları: Pazar / Rakipler / Patent / Hibe + bulgu sayısı
//   3. Ayrıntılar: özet, bayraklar, ilk rakipler, kriter dökümü (puan/5, ağırlık,
//      tek satır gerekçe, kaynak linkleri)
//   4. children: karar alanı (en altta turkuaz "Derin araştırma" butonu)
// Toplam puanı kod hesapladı; metinler rapordan aynen, yeni sayı yok.
// Bulgu sayıları ajan çıktılarından sayılır (findings.length), LLM üretmez.

const AGENT_ORDER: AgentName[] = ["market", "competitors", "patents", "grants"];

export function percentLabel(weight: number, locale: string) {
  const value = Math.round(weight * 100);
  return locale === "tr" ? `%${value}` : `${value}%`;
}

export default function PreliminaryReport({
  report,
  findings,
  children,
}: {
  report: ReportSnapshot;
  /** Ajan başına bulgu sayısı (null: ajan sonuç vermedi) */
  findings: Partial<Record<AgentName, number | null>>;
  children?: ReactNode;
}) {
  const { t, locale } = useI18n();
  const { content } = report;
  const r = (key: string, params?: Record<string, string | number>) => t(`IdeaDetailPage.report.${key}`, params);

  return (
    <View style={styles.stack}>
      <Card style={styles.heroCard}>
        <Label>{r("title")}</Label>
        <ScoreRing score={report.score} band={report.band} size={176} />
        <Text style={styles.heroLabel}>{t("Score.label")}</Text>
        <BandLabel band={report.band} />
        <View style={styles.verdict}>
          <Text style={styles.verdictLabel}>{r("recommendation")}</Text>
          <Text style={styles.verdictValue}>{r(`choice.${content.recommendation}`)}</Text>
        </View>
        <Body style={styles.center}>{content.recommendation_rationale}</Body>
      </Card>

      <Card>
        <Heading style={styles.title}>{t("Mobile.reportScreen.agentsTitle")}</Heading>
        {AGENT_ORDER.map((agent, i) => (
          <AgentRow key={agent} agent={agent} count={findings[agent] ?? null} first={i === 0} />
        ))}
      </Card>

      <Card>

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
              <Text style={styles.weight}>{r("weight", { weight: percentLabel(reportWeights(content)[score.criterion], locale) })}</Text>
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
      </Card>
      {children}
    </View>
  );
}

function AgentRow({ agent, count, first }: { agent: AgentName; count: number | null; first: boolean }) {
  const { t } = useI18n();
  const name = t(`IdeaDetailPage.progress.agents.${agent}`);
  const findings = count == null ? t("Mobile.reportScreen.noFindings") : t("Mobile.reportScreen.findings", { count });
  return (
    <View accessible accessibilityLabel={t("Mobile.reportScreen.agentRow", { agent: name, findings })} style={[styles.agentRow, !first && styles.agentRowLine]}>
      <View style={styles.agentIcon}>
        <Ionicons name={AGENT_ICONS[agent]} size={20} color={colors.brand} />
      </View>
      <Text style={styles.agentName}>{name}</Text>
      <View style={[styles.countPill, !count && styles.countPillEmpty]}>
        <Text style={[styles.countText, !count && styles.countTextEmpty]}>{findings}</Text>
      </View>
    </View>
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
  stack: { gap: space.lg },
  title: { fontSize: 20, lineHeight: 28 },
  heroCard: { alignItems: "center", paddingVertical: space.xl },
  heroLabel: { fontFamily: fonts.medium, fontSize: 15, color: colors.muted },
  verdict: { flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.sm, borderRadius: radius.pill, backgroundColor: colors.brandSoft },
  verdictLabel: { fontFamily: fonts.body, fontSize: 14, color: colors.muted },
  verdictValue: { fontFamily: fonts.heading, fontSize: 15, color: colors.brand },
  center: { textAlign: "center" },
  agentRow: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: 52 },
  agentRowLine: { borderTopWidth: 1, borderTopColor: colors.line },
  agentIcon: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center", backgroundColor: colors.surface2 },
  agentName: { flex: 1, fontFamily: fonts.semibold, fontSize: 16, color: colors.text },
  countPill: { paddingHorizontal: space.md, paddingVertical: 6, borderRadius: radius.pill, backgroundColor: colors.brandSoft },
  countPillEmpty: { backgroundColor: colors.surface2 },
  countText: { fontFamily: fonts.semibold, fontSize: 14, color: colors.brand, fontVariant: ["tabular-nums"] },
  countTextEmpty: { color: colors.muted },
  block: { gap: space.sm },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  small: { fontSize: 14, lineHeight: 20 },
  criterion: { gap: 6, paddingVertical: space.sm, borderTopWidth: 1, borderTopColor: colors.line },
  criterionHead: { flexDirection: "row", justifyContent: "space-between", gap: space.md },
  criterionName: { flex: 1, fontFamily: fonts.semibold, fontSize: 15, color: colors.text },
  weight: { fontFamily: fonts.body, fontSize: 13, color: colors.muted, fontVariant: ["tabular-nums"] },
  rationale: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.text },
});
