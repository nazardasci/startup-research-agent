import { useCallback, useMemo, useRef, useState, type ReactNode } from "react";
import { FlatList, Pressable, RefreshControl, StyleSheet, Text, View, type FlatListInstance } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import type { FullReport, Source } from "@sra/shared";
import { reportHighlights } from "../../../../web/src/lib/reports/highlights.ts";
import ScoreRing from "@/components/ScoreRing";
import { openUrl } from "@/components/SourceLinks";
import { BandLabel, Body, Heading } from "@/components/ui";
import { hostOf, type FullReportView as Report } from "@/lib/full-report";
import { useI18n } from "@/lib/i18n";
import { colors, fonts, radius, space, TOUCH } from "@/lib/theme";
import { CanvasView, Competitors, ContactsView, Grants, Paragraphs, Patents, RoadmapView, ScoreBreakdown, SwotView } from "./Blocks";
import { CitationProvider, SentenceText, Sentences } from "./Citations";
import ReportActions from "./ReportActions";

// Detaylı rapor (web'deki FullReportView ile aynı sıra): üst bölüm (puan,
// öneri, öne çıkan riskler ve kilit bulgular, PDF / paylaşım), içindekiler,
// bölümler, Lean Canvas, SWOT, yol haritası, iletişim, kaynakça.
// Uzun rapor FlatList ile çizilir: her bölüm ve kaynakçadaki her kaynak bir
// satır; içindekilerden dokununca ilgili satıra kaydırılır.

type Item =
  | { key: string; type: "hero" }
  | { key: string; type: "toc" }
  | { key: string; type: "section"; title: string; body: ReactNode }
  | { key: string; type: "bibliography"; title: string }
  | { key: string; type: "source"; source: Source };

export default function FullReportView({ report, refreshing, onRefresh }: { report: Report; refreshing: boolean; onRefresh: () => void }) {
  const { t } = useI18n();
  const list = useRef<FlatListInstance>(null);
  const [showTop, setShowTop] = useState(false);
  const { content } = report;

  const items = useMemo<Item[]>(() => {
    const s = (id: string) => t(`ReportPage.sections.${id}`);
    const sections: Item[] = content.sections.map((section) => ({
      key: `section-${section.id}`,
      type: "section",
      title: s(section.id),
      body: (
        <>
          <Paragraphs section={section} />
          {section.id === "competitors" && <Competitors report={content} />}
          {section.id === "patents" && <Patents report={content} />}
          {section.id === "grants" && <Grants report={content} />}
          {section.id === "score" && <ScoreBreakdown report={content} />}
        </>
      ),
    }));
    const extra: Item[] = [
      ...(content.canvas ? [{ key: "section-canvas", type: "section" as const, title: s("canvas"), body: <CanvasView canvas={content.canvas} /> }] : []),
      ...(content.swot ? [{ key: "section-swot", type: "section" as const, title: s("swot"), body: <SwotView swot={content.swot} /> }] : []),
      ...(content.roadmap
        ? [{ key: "section-roadmap", type: "section" as const, title: s("roadmap"), body: <RoadmapView roadmap={content.roadmap} report={content} /> }]
        : []),
      ...(content.contacts
        ? [{ key: "section-contacts", type: "section" as const, title: s("contacts"), body: <ContactsView contacts={content.contacts} /> }]
        : []),
    ];
    return [
      { key: "hero", type: "hero" },
      { key: "toc", type: "toc" },
      ...sections,
      ...extra,
      { key: "bibliography", type: "bibliography", title: t("ReportPage.bibliography") },
      ...content.sources.map((source) => ({ key: `source-${source.id}`, type: "source" as const, source })),
    ];
  }, [content, t]);

  const tocEntries = items.flatMap((item, index) =>
    item.type === "section" || item.type === "bibliography" ? [{ index, title: item.title, key: item.key }] : [],
  );
  const tocIndex = items.findIndex((item) => item.type === "toc");

  const scrollTo = useCallback((index: number) => {
    list.current?.scrollToIndex({ index, animated: true, viewPosition: 0 });
  }, []);

  const renderItem = ({ item }: { item: Item }) => <View style={item.type === "source" ? undefined : styles.cell}>{renderContent(item)}</View>;

  const renderContent = (item: Item) => {
    switch (item.type) {
      case "hero":
        return <Hero report={report} />;
      case "toc":
        return (
          <View style={styles.toc}>
            <Text style={styles.tocTitle}>{t("ReportPage.toc")}</Text>
            {tocEntries.map((entry, i) => (
              <Pressable
                key={entry.key}
                accessibilityRole="button"
                accessibilityHint={t("Mobile.report.tocHint")}
                onPress={() => scrollTo(entry.index)}
                style={({ pressed }) => [styles.tocRow, pressed && styles.pressed]}
              >
                <Text style={styles.tocNumber}>{i + 1}</Text>
                <Text style={styles.tocText}>{entry.title}</Text>
                <Ionicons name="chevron-down" size={16} color={colors.muted} accessible={false} />
              </Pressable>
            ))}
          </View>
        );
      case "section":
        return (
          <View style={styles.section}>
            <Heading style={styles.sectionTitle} accessibilityRole="header">
              {item.title}
            </Heading>
            {item.body}
          </View>
        );
      case "bibliography":
        return (
          <View style={styles.section}>
            <Heading style={styles.sectionTitle} accessibilityRole="header">
              {item.title}
            </Heading>
            <Body muted style={styles.small}>
              {t("ReportPage.flaggedNote", { count: content.source_check.flagged })}
            </Body>
          </View>
        );
      case "source":
        return <SourceRow source={item.source} />;
    }
  };

  return (
    <CitationProvider sources={content.sources}>
      <FlatList
        ref={list}
        data={items}
        keyExtractor={(item) => item.key}
        renderItem={renderItem}
        contentContainerStyle={styles.content}
        initialNumToRender={4}
        windowSize={7}
        onScroll={(event) => setShowTop(event.nativeEvent.contentOffset.y > 800)}
        scrollEventThrottle={200}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={onRefresh} tintColor={colors.brand} colors={[colors.brand]} />}
        onScrollToIndexFailed={({ index, averageItemLength }) => {
          // Satır henüz çizilmediyse önce tahmini konuma, sonra tam satıra
          list.current?.scrollToOffset({ offset: averageItemLength * index, animated: true });
          setTimeout(() => list.current?.scrollToIndex({ index, animated: true, viewPosition: 0 }), 350);
        }}
      />
      {showTop && tocIndex >= 0 && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={t("ReportPage.toc")}
          onPress={() => scrollTo(tocIndex)}
          style={({ pressed }) => [styles.fab, pressed && styles.pressed]}
        >
          <Ionicons name="list" size={18} color={colors.onBrand} accessible={false} />
          <Text style={styles.fabText}>{t("ReportPage.toc")}</Text>
        </Pressable>
      )}
    </CitationProvider>
  );
}

function Hero({ report }: { report: Report }) {
  const { t, formatDate } = useI18n();
  const { content } = report;
  const { verdict, risks, findings } = reportHighlights(content);
  return (
    <View style={styles.hero}>
      <View style={styles.head}>
        <Text style={styles.kicker}>
          {t("ReportPage.title")} · {formatDate(report.createdAt)}
        </Text>
        <Heading>{report.ideaTitle || t("ReportPage.title")}</Heading>
      </View>
      <View style={styles.scoreRow}>
        <ScoreRing score={report.score} band={report.band} size={112} />
        <View style={styles.flex}>
          <Text style={styles.label}>{t("Score.label")}</Text>
          <BandLabel band={report.band} />
        </View>
      </View>
      <ReportActions reportId={report.id} title={report.ideaTitle} />
      {verdict && (
        <View style={styles.block}>
          <Text style={styles.label}>{t("ReportPage.hero.verdict")}</Text>
          <Sentences items={[verdict]} style={styles.verdict} />
        </View>
      )}
      <HighlightList title={t("ReportPage.hero.risks")} items={risks} icon />
      <HighlightList title={t("ReportPage.hero.findings")} items={findings} />
      {content.missing_agents.length > 0 && (
        <Body muted style={styles.small}>
          {t("ReportPage.missingAgents", { agents: content.missing_agents.map((a) => t(`ReportPage.agents.${a}`)).join(", ") })}
        </Body>
      )}
    </View>
  );
}

function HighlightList({ title, items, icon = false }: { title: string; items: FullReport["sections"][number]["paragraphs"][number]; icon?: boolean }) {
  if (!items.length) return null;
  return (
    <View style={styles.block}>
      <Text style={styles.listTitle}>{title}</Text>
      {items.map((item, i) => (
        <View key={i} style={styles.highlight}>
          {icon ? (
            <Ionicons name="flag-outline" size={14} color={colors.medium} style={styles.marker} accessible={false} />
          ) : (
            <Text style={styles.number}>{i + 1}</Text>
          )}
          <Text style={[styles.text, styles.flex]}>
            <SentenceText sentence={item} />
          </Text>
        </View>
      ))}
    </View>
  );
}

function SourceRow({ source }: { source: Source }) {
  const { t, formatDate } = useI18n();
  return (
    <Pressable
      accessibilityRole="link"
      accessibilityLabel={`${source.id}. ${source.title}, ${hostOf(source.url)}`}
      accessibilityHint={t("Mobile.common.opensBrowser")}
      onPress={() => openUrl(source.url)}
      style={({ pressed }) => [styles.source, pressed && styles.pressed]}
    >
      <Text style={styles.sourceId}>{source.id}</Text>
      <View style={styles.flex}>
        <Text style={styles.sourceHost}>{hostOf(source.url)}</Text>
        <Text style={styles.sourceTitle}>{source.title} ↗</Text>
        <Text style={styles.sourceMeta}>{t("ReportPage.accessed", { date: formatDate(source.accessed_at) })}</Text>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  content: { padding: space.lg, paddingBottom: 96 },
  cell: { marginBottom: space.xxl },
  flex: { flex: 1 },
  hero: { gap: space.lg, paddingBottom: space.lg, borderBottomWidth: 1, borderBottomColor: colors.line },
  head: { gap: space.xs },
  kicker: { fontFamily: fonts.medium, fontSize: 12, color: colors.brand, textTransform: "uppercase", letterSpacing: 0.5 },
  scoreRow: { flexDirection: "row", alignItems: "center", gap: space.lg },
  label: { fontFamily: fonts.medium, fontSize: 14, color: colors.muted, marginBottom: space.xs },
  block: { gap: space.sm },
  verdict: { fontFamily: fonts.heading, fontSize: 17, lineHeight: 26 },
  listTitle: { fontFamily: fonts.semibold, fontSize: 16, color: colors.text },
  highlight: { flexDirection: "row", gap: space.md },
  marker: { marginTop: 4 },
  number: { width: 14, fontFamily: fonts.medium, fontSize: 14, lineHeight: 22, color: colors.muted },
  text: { fontFamily: fonts.body, fontSize: 15, lineHeight: 22, color: colors.text },
  small: { fontSize: 14, lineHeight: 20 },
  toc: { gap: 2, padding: space.md, borderRadius: radius.lg, backgroundColor: colors.surface, borderWidth: 1, borderColor: colors.line },
  tocTitle: { fontFamily: fonts.heading, fontSize: 18, color: colors.text, marginBottom: space.sm },
  tocRow: { flexDirection: "row", alignItems: "center", gap: space.md, minHeight: TOUCH },
  tocNumber: { width: 22, fontFamily: fonts.medium, fontSize: 13, color: colors.brand, fontVariant: ["tabular-nums"] },
  tocText: { flex: 1, fontFamily: fonts.medium, fontSize: 15, color: colors.text },
  pressed: { opacity: 0.75 },
  section: { gap: space.lg },
  sectionTitle: { fontSize: 22, lineHeight: 30 },
  source: { flexDirection: "row", gap: space.md, paddingVertical: space.sm, borderTopWidth: 1, borderTopColor: colors.line },
  sourceId: { width: 36, fontFamily: fonts.medium, fontSize: 12, color: colors.muted, paddingTop: 2 },
  sourceHost: { fontFamily: fonts.semibold, fontSize: 14, color: colors.text },
  sourceTitle: { fontFamily: fonts.body, fontSize: 14, lineHeight: 20, color: colors.brand },
  sourceMeta: { fontFamily: fonts.body, fontSize: 12, color: colors.muted },
  fab: {
    position: "absolute",
    right: space.lg,
    bottom: space.xl,
    flexDirection: "row",
    alignItems: "center",
    gap: space.sm,
    minHeight: TOUCH,
    paddingHorizontal: space.lg,
    borderRadius: TOUCH / 2,
    backgroundColor: colors.brand,
  },
  fabText: { fontFamily: fonts.semibold, fontSize: 15, color: colors.onBrand },
});
