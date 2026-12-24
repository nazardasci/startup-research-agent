import { useState, type ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { computeScore, reportWeights } from "@sra/agents/score";
import type {
  Contacts,
  FullReport,
  FullReportSection,
  LeanCanvas,
  LeanCanvasBoxId,
  Roadmap,
  StrategyItem,
  Swot,
  SwotQuadrantId,
} from "@sra/shared";
import { officialUrl } from "../../../../web/src/lib/reports/links.ts";
import CriterionBar from "@/components/CriterionBar";
import { percentLabel } from "@/components/PreliminaryReport";
import { Label, Tag } from "@/components/Section";
import { openUrl } from "@/components/SourceLinks";
import { Body, Button } from "@/components/ui";
import { hostOf } from "@/lib/full-report";
import { useI18n } from "@/lib/i18n";
import { colors, fonts, radius, space, TOUCH } from "@/lib/theme";
import { Cite, SentenceList, Sentences } from "./Citations";

// Detaylı raporun bölümleri. Web'deki tablolar telefonda okunur kartlar
// halinde (her satır bir kart, sütun adları etiket). İçerik rapordan aynen;
// sayı üretilmez (puan dökümünü computeScore hesaplar, web ile aynı).

const t2 = (t: (k: string, p?: Record<string, string | number>) => string) => (key: string, params?: Record<string, string | number>) =>
  t(`ReportPage.${key}`, params);

export function Paragraphs({ section }: { section: FullReportSection }) {
  const { t } = useI18n();
  if (!section.paragraphs.length) {
    return section.id === "score" ? null : <Body muted>{t("ReportPage.noText")}</Body>;
  }
  return (
    <View style={styles.paragraphs}>
      {section.paragraphs.map((paragraph, i) => (
        <Sentences key={i} items={paragraph} />
      ))}
    </View>
  );
}

function RowCard({ children }: { children: ReactNode }) {
  return <View style={styles.rowCard}>{children}</View>;
}

/** Etiket + değer; değer yoksa "belirtilmedi" ya da "bulunamadı" notu */
function Field({ label, value, missing, mono }: { label: string; value: string | null; missing: string; mono?: boolean }) {
  return (
    <View style={styles.field}>
      <Label>{label}</Label>
      {value ? <Text style={[styles.value, mono && styles.mono]}>{value}</Text> : <Text style={styles.missing}>{missing}</Text>}
    </View>
  );
}

function NameLink({ url, children, sourceId }: { url: string | null; children: string; sourceId?: string }) {
  const { t } = useI18n();
  return (
    <Text style={styles.name}>
      {url ? (
        <Text style={styles.link} onPress={() => openUrl(url)} accessibilityRole="link" accessibilityHint={t("Mobile.common.opensBrowser")}>
          {children} ↗
        </Text>
      ) : (
        children
      )}
      {sourceId && <Cite id={sourceId} />}
    </Text>
  );
}

function VerifyDate() {
  const { t } = useI18n();
  return (
    <Tag color={colors.medium} icon={<Ionicons name="warning-outline" size={12} color={colors.medium} accessible={false} />}>
      {t("ReportPage.verifyDate")}
    </Tag>
  );
}

export function Competitors({ report }: { report: FullReport }) {
  const { t } = useI18n();
  const r = t2(t);
  if (!report.competitors.length) return <Body muted>{r("noCompetitors")}</Body>;
  return (
    <View style={styles.cards}>
      {report.competitors.map((c) => (
        <RowCard key={c.name}>
          <NameLink url={c.url} sourceId={c.source_id}>
            {c.name}
          </NameLink>
          <Field label={r("table.product")} value={c.product} missing={r("notStated")} />
          <View style={styles.pair}>
            <Field label={r("table.price")} value={c.price} missing={r("notFound")} />
            <Field label={r("table.pricingModel")} value={c.pricing_model} missing={r("notFound")} />
          </View>
          <Field label={r("table.difference")} value={c.difference} missing={r("notStated")} />
        </RowCard>
      ))}
    </View>
  );
}

export function Patents({ report }: { report: FullReport }) {
  const { t } = useI18n();
  const r = t2(t);
  if (!report.patents.length) return <Body muted>{r("noPatents")}</Body>;
  return (
    <View style={styles.cards}>
      {report.patents.map((p) => (
        <RowCard key={p.title}>
          <NameLink url={p.url} sourceId={p.source_id}>
            {p.title}
          </NameLink>
          <View style={styles.pair}>
            <Field label={r("table.patentNumber")} value={p.patent_number} missing={r("notStated")} mono />
            <Field label={r("table.owner")} value={p.owner} missing={r("notStated")} />
          </View>
          <Field label={r("table.relevance")} value={p.relevance} missing={r("notStated")} />
        </RowCard>
      ))}
    </View>
  );
}

export function Grants({ report }: { report: FullReport }) {
  const { t } = useI18n();
  const r = t2(t);
  if (!report.grants.length) return <Body muted>{r("noGrants")}</Body>;
  return (
    <View style={styles.cards}>
      {report.grants.map((g) => (
        <RowCard key={g.program}>
          <NameLink url={g.url} sourceId={g.source_id}>
            {g.program}
          </NameLink>
          <View style={styles.pair}>
            <Field label={r("table.amount")} value={g.amount} missing={r("notStated")} />
            <Field label={r("table.deadline")} value={g.deadline} missing={r("notStated")} />
          </View>
          {!g.deadline_verified && <VerifyDate />}
        </RowCard>
      ))}
    </View>
  );
}

export function ScoreBreakdown({ report }: { report: FullReport }) {
  const { t, locale, formatNumber } = useI18n();
  const r = t2(t);
  const { score, items } = computeScore(report.scores, reportWeights(report));
  return (
    <View style={styles.cards}>
      {items.map((item) => {
        const entry = report.scores.find((s) => s.criterion === item.criterion)!;
        return (
          <RowCard key={item.criterion}>
            <Text style={styles.name}>{r(`criterion.${item.criterion}`)}</Text>
            <CriterionBar value={item.value} label={r("criterionValue", { value: item.value })} />
            <View style={styles.pair}>
              <Field label={r("table.weight")} value={percentLabel(item.weight, locale)} missing="" mono />
              <Field label={r("table.points")} value={formatNumber(item.points)} missing="" mono />
            </View>
            <Sentences items={[{ text: entry.rationale, source_ids: entry.source_ids, flag: null }]} style={styles.small} />
          </RowCard>
        );
      })}
      <View style={[styles.rowCard, styles.total]}>
        <Text style={styles.name}>{r("total")}</Text>
        <Text style={styles.totalValue}>{score}</Text>
      </View>
      <Text style={styles.formula}>{r("formula", { sum: items.map((item) => formatNumber(item.points)).join(" + "), total: score })}</Text>
      <Body muted style={styles.small}>
        {r("formulaNote")}
      </Body>
    </View>
  );
}

// ---------- İş modeli kanvası ve SWOT ----------

function StrategyList({ items }: { items: StrategyItem[] }) {
  const { t } = useI18n();
  if (!items.length) return <Text style={styles.missing}>{t("ReportPage.strategy.empty")}</Text>;
  return (
    <View style={styles.list}>
      {items.map((item, i) => (
        <View key={i} style={styles.strategyItem}>
          {item.assumption && (
            <Tag color={colors.medium} icon={<Ionicons name="help-circle-outline" size={12} color={colors.medium} accessible={false} />}>
              {t("ReportPage.strategy.assumption")}
            </Tag>
          )}
          <Sentences items={[item]} style={item.assumption ? styles.assumption : styles.small} />
        </View>
      ))}
    </View>
  );
}

// Lean Canvas kutuları numara sırasıyla (telefonda alt alta)
const CANVAS_ORDER: LeanCanvasBoxId[] = [
  "problem",
  "customer_segments",
  "unique_value_proposition",
  "solution",
  "channels",
  "revenue_streams",
  "cost_structure",
  "key_metrics",
  "unfair_advantage",
];

export function CanvasView({ canvas }: { canvas: LeanCanvas }) {
  const { t } = useI18n();
  return (
    <View style={styles.cards}>
      <Body muted style={styles.small}>
        {t("ReportPage.strategy.canvasNote")}
      </Body>
      {CANVAS_ORDER.map((id, i) => (
        <RowCard key={id}>
          <Text style={styles.boxTitle}>
            <Text style={styles.boxNumber}>{i + 1} </Text>
            {t(`ReportPage.strategy.box.${id}`)}
          </Text>
          <StrategyList items={canvas[id]} />
        </RowCard>
      ))}
    </View>
  );
}

const SWOT_COLOR: Record<SwotQuadrantId, string> = {
  strengths: colors.good,
  weaknesses: colors.medium,
  opportunities: colors.brand,
  threats: colors.weak,
};
const SWOT_ORDER: SwotQuadrantId[] = ["strengths", "weaknesses", "opportunities", "threats"];

export function SwotView({ swot }: { swot: Swot }) {
  const { t } = useI18n();
  return (
    <View style={styles.cards}>
      <Body muted style={styles.small}>
        {t("ReportPage.strategy.swotNote")}
      </Body>
      {SWOT_ORDER.map((id) => (
        <View key={id} style={[styles.rowCard, { borderLeftWidth: 4, borderLeftColor: SWOT_COLOR[id] }]}>
          <Text style={[styles.boxTitle, { color: SWOT_COLOR[id] }]}>
            {t(`ReportPage.strategy.quadrant.${id}`)}{" "}
            <Text style={styles.scope}>
              {id === "strengths" || id === "weaknesses" ? t("ReportPage.strategy.internal") : t("ReportPage.strategy.external")}
            </Text>
          </Text>
          <StrategyList items={swot[id]} />
        </View>
      ))}
    </View>
  );
}

// ---------- Yol haritası ----------

function Block({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <View style={styles.block}>
      <Label>{title}</Label>
      {note && <Text style={styles.note}>{note}</Text>}
      {children}
    </View>
  );
}

export function RoadmapView({ roadmap, report }: { roadmap: Roadmap; report: FullReport }) {
  const { t } = useI18n();
  const r = t2(t);
  const grants = new Map(report.grants.map((g) => [g.program, g]));
  return (
    <View style={styles.cards}>
      {roadmap.phases.map((phase, i) => (
        <View key={phase.id} style={styles.phase}>
          <View style={styles.phaseHead}>
            <View style={styles.phaseNumber}>
              <Text style={styles.phaseNumberText}>{i + 1}</Text>
            </View>
            <View style={styles.flex}>
              <Text style={styles.note}>{r(`plan.period.${phase.id}`)}</Text>
              <Text style={styles.phaseTitle}>{r(`plan.phase.${phase.id}`)}</Text>
            </View>
          </View>
          {phase.goal.length > 0 && <Sentences items={phase.goal} />}
          {phase.tasks.length > 0 && (
            <Block title={r("plan.tasks")}>
              <SentenceList items={phase.tasks} />
            </Block>
          )}
          {phase.success_metrics.length > 0 && (
            <Block title={r("plan.metrics")} note={r("plan.metricsNote")}>
              <SentenceList items={phase.success_metrics} />
            </Block>
          )}
          {phase.team.length > 0 && (
            <Block title={r("plan.team")}>
              <Text style={styles.value}>{phase.team.join(" · ")}</Text>
            </Block>
          )}
          {phase.risks.length > 0 && (
            <Block title={r("plan.risks")}>
              <SentenceList items={phase.risks} />
            </Block>
          )}
          <Block title={r("plan.budget")}>
            {phase.budget.length > 0 ? <SentenceList items={phase.budget} /> : <Text style={styles.missing}>{r("plan.noBudget")}</Text>}
          </Block>
          {phase.grants.length > 0 && (
            <Block title={r("plan.grants")}>
              {phase.grants.map((name) => {
                const grant = grants.get(name);
                return (
                  <View key={name} style={styles.grant}>
                    <NameLink url={grant?.url ?? null} sourceId={grant?.source_id}>
                      {name}
                    </NameLink>
                    <Text style={styles.note}>{grant?.deadline ? r("plan.deadline", { date: grant.deadline }) : r("plan.noDeadline")}</Text>
                    {grant?.deadline && !grant.deadline_verified && <VerifyDate />}
                  </View>
                );
              })}
            </Block>
          )}
        </View>
      ))}
      {roadmap.mvp_features.length > 0 && (
        <Block title={r("plan.mvpFeatures")}>
          <SentenceList items={roadmap.mvp_features} ordered />
        </Block>
      )}
      {roadmap.deferred.length > 0 && (
        <Block title={r("plan.deferred")}>
          <SentenceList items={roadmap.deferred} />
        </Block>
      )}
    </View>
  );
}

// ---------- Kimlerle iletişime geçmeli ----------

function CopyButton({ text }: { text: string }) {
  const { t } = useI18n();
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  return (
    <Button
      variant="secondary"
      icon={state === "copied" ? "checkmark" : "copy-outline"}
      label={t(state === "copied" ? "ReportPage.plan.copied" : state === "failed" ? "ReportPage.plan.copyFailed" : "ReportPage.plan.copy")}
      onPress={() =>
        Clipboard.setStringAsync(text).then(
          (ok) => setState(ok ? "copied" : "failed"),
          () => setState("failed"),
        )
      }
      accessibilityHint={t("ReportPage.plan.message")}
    />
  );
}

export function ContactsView({ contacts }: { contacts: Contacts }) {
  const { t } = useI18n();
  const r = t2(t);
  return (
    <View style={styles.cards}>
      <Text style={styles.subTitle}>{r("plan.institutions")}</Text>
      <Body muted style={styles.small}>
        {r("plan.institutionsNote")}
      </Body>
      {contacts.institutions.length ? (
        contacts.institutions.map((inst) => {
          const url = officialUrl(inst.url);
          return (
            <RowCard key={inst.name}>
              <NameLink url={url} sourceId={inst.source_id}>
                {inst.name}
              </NameLink>
              {url ? <Text style={styles.note}>{hostOf(inst.url)}</Text> : <Text style={styles.missing}>{r("plan.noOfficialSite")}</Text>}
              <View style={styles.pair}>
                <Field label={r("plan.table.type")} value={r(`plan.institutionType.${inst.type}`)} missing="" />
                <Field label={r("plan.table.phase")} value={`${r(`plan.phase.${inst.phase}`)} (${r(`plan.period.${inst.phase}`)})`} missing="" />
              </View>
              <Block title={r("plan.table.why")}>
                <Sentences items={inst.why} style={styles.small} />
              </Block>
            </RowCard>
          );
        })
      ) : (
        <Body muted>{r("plan.noInstitutions")}</Body>
      )}

      {contacts.roles.length > 0 && (
        <>
          <Text style={styles.subTitle}>{r("plan.roles")}</Text>
          <Body muted style={styles.small}>
            {r("plan.rolesNote")}
          </Body>
          {contacts.roles.map((role) => (
            <RowCard key={role.role}>
              <Text style={styles.name}>{role.role}</Text>
              <Tag>{r(`plan.phase.${role.phase}`)}</Tag>
              <Text style={styles.value}>{role.why}</Text>
              <Pressable
                accessibilityRole="link"
                accessibilityLabel={r("plan.linkedin", { role: role.search_keywords })}
                accessibilityHint={t("Mobile.common.opensBrowser")}
                onPress={() => openUrl(role.linkedin_url)}
                style={({ pressed }) => [styles.linkedin, pressed && styles.pressed]}
              >
                <View style={styles.inBadge}>
                  <Text style={styles.inText}>in</Text>
                </View>
                <Text style={styles.linkedinText} numberOfLines={2}>
                  {r("plan.linkedin", { role: role.search_keywords })}
                </Text>
                <Ionicons name="open-outline" size={14} color={colors.brand} accessible={false} />
              </Pressable>
            </RowCard>
          ))}
        </>
      )}

      {contacts.interview_questions.length > 0 && (
        <>
          <Text style={styles.subTitle}>{r("plan.questions")}</Text>
          <View style={styles.list}>
            {contacts.interview_questions.map((q, i) => (
              <View key={i} style={styles.strategyRow}>
                <Text style={styles.bullet}>{i + 1}.</Text>
                <Text style={[styles.value, styles.flex]}>{q}</Text>
              </View>
            ))}
          </View>
        </>
      )}

      <Text style={styles.subTitle}>{r("plan.message")}</Text>
      <Body muted style={styles.small}>
        {r("plan.messageNote")}
      </Body>
      <View style={styles.message}>
        <Text style={styles.value} selectable>
          {contacts.first_message}
        </Text>
      </View>
      <CopyButton text={contacts.first_message} />
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  paragraphs: { gap: space.lg },
  cards: { gap: space.md },
  rowCard: {
    gap: space.sm,
    padding: space.md,
    borderRadius: radius.md,
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.line,
  },
  pair: { flexDirection: "row", gap: space.md },
  field: { flex: 1, gap: 2 },
  value: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: colors.text },
  mono: { fontVariant: ["tabular-nums"], fontFamily: fonts.medium },
  missing: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.muted, fontStyle: "italic" },
  name: { fontFamily: fonts.semibold, fontSize: 16, lineHeight: 22, color: colors.text },
  link: { color: colors.brand },
  small: { fontSize: 14, lineHeight: 21 },
  assumption: { fontSize: 13, lineHeight: 19, color: colors.muted },
  total: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", backgroundColor: colors.surface2 },
  totalValue: { fontFamily: fonts.headingBold, fontSize: 22, color: colors.text },
  formula: { fontFamily: fonts.medium, fontSize: 14, lineHeight: 20, color: colors.text },
  list: { gap: space.sm },
  strategyItem: { gap: 4 },
  strategyRow: { flexDirection: "row", gap: space.sm },
  bullet: { width: 22, fontFamily: fonts.medium, fontSize: 15, lineHeight: 22, color: colors.muted },
  boxTitle: { fontFamily: fonts.semibold, fontSize: 15, color: colors.text },
  boxNumber: { color: colors.brand },
  scope: { fontFamily: fonts.body, fontSize: 12, color: colors.muted },
  block: { gap: 6 },
  note: { fontFamily: fonts.body, fontSize: 13, lineHeight: 18, color: colors.muted },
  phase: { gap: space.md, paddingLeft: space.md, borderLeftWidth: 2, borderLeftColor: colors.line, paddingBottom: space.md },
  phaseHead: { flexDirection: "row", alignItems: "center", gap: space.md },
  phaseNumber: { width: 28, height: 28, borderRadius: 14, backgroundColor: colors.surface2, alignItems: "center", justifyContent: "center" },
  phaseNumberText: { fontFamily: fonts.semibold, fontSize: 14, color: colors.brand },
  phaseTitle: { fontFamily: fonts.heading, fontSize: 18, lineHeight: 24, color: colors.text },
  grant: { gap: 4, paddingVertical: 4 },
  subTitle: { fontFamily: fonts.heading, fontSize: 17, lineHeight: 24, color: colors.text, marginTop: space.sm },
  linkedin: {
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    minHeight: TOUCH,
    paddingHorizontal: space.md,
    borderRadius: radius.sm,
    backgroundColor: colors.surface2,
  },
  pressed: { opacity: 0.8 },
  inBadge: { width: 22, height: 22, borderRadius: 4, backgroundColor: colors.linkedin, alignItems: "center", justifyContent: "center" },
  inText: { fontFamily: fonts.semibold, fontSize: 13, color: colors.onLinkedin },
  linkedinText: { flex: 1, fontFamily: fonts.medium, fontSize: 14, color: colors.brand },
  message: { padding: space.md, borderLeftWidth: 2, borderLeftColor: colors.line, backgroundColor: colors.surface },
});
