import "server-only";
import { join } from "node:path";
import { Document, Font, Link, Page, renderToBuffer, StyleSheet, Text, View, type Styles } from "@react-pdf/renderer";
import { createFormatter, createTranslator } from "next-intl";
import { computeScore } from "@sra/agents/score";
import {
  LeanCanvasBoxIdSchema,
  SwotQuadrantIdSchema,
  type FullReport,
  type LeanCanvas,
  type LeanCanvasBoxId,
  type ReportSentence,
  type StrategyItem,
  type Swot,
  type SwotQuadrantId,
} from "@sra/shared";
import en from "../../../messages/en.json";
import tr from "../../../messages/tr.json";
import { officialUrl } from "@/lib/reports/links";
import { hostOf, type FullReportRecord } from "@/lib/reports/full";

// Detaylı raporun PDF'i (@react-pdf/renderer): kapak (fikir adı, tarih, puan),
// içindekiler, bölümler, tablolar, puan dökümü, iş modeli kanvası ve SWOT
// (her biri tek sayfa; kanvas sığarsa yatay), yol haritası, iletişim ve kaynakça. Açık zemin,
// yazdırılabilir. Etiketler raporun dilinde (tr.json / en.json), metinler
// rapordan aynen. Türkçe karakterler için Noto Sans TTF gömülür (public/fonts;
// Figtree'de "ş" sonrası fazladan boşluk görünüyordu).

const FONT_DIR = join(process.cwd(), "public", "fonts");
Font.register({
  family: "Noto Sans",
  fonts: [
    { src: join(FONT_DIR, "NotoSans-Regular.ttf") },
    { src: join(FONT_DIR, "NotoSans-Bold.ttf"), fontWeight: 700 },
  ],
});
// Sözcükleri bölme (Türkçe için yanlış tirelemeyi önler)
Font.registerHyphenationCallback((word) => [word]);

const MESSAGES = { tr, en } as const;
type Locale = keyof typeof MESSAGES;

const INK = "#111827";
const MUTED = "#6b7280";
const LINE = "#d1d5db";
const SOFT = "#f3f4f6";
const LINK = "#0e7490";

const s = StyleSheet.create({
  page: { paddingTop: 48, paddingBottom: 56, paddingHorizontal: 48, fontFamily: "Noto Sans", fontSize: 10, color: INK, lineHeight: 1.45 },
  brand: { fontSize: 10, color: MUTED, marginBottom: 120 },
  coverKind: { fontSize: 12, color: LINK, fontWeight: 700, marginBottom: 8 },
  coverTitle: { fontSize: 26, fontWeight: 700, lineHeight: 1.2, marginBottom: 16 },
  coverMeta: { fontSize: 11, color: MUTED, marginBottom: 32 },
  scoreBox: { borderWidth: 1, borderColor: LINE, borderRadius: 6, padding: 16, width: 260 },
  scoreNumber: { fontSize: 32, fontWeight: 700, lineHeight: 1.2, marginBottom: 4 },
  h1: { fontSize: 16, fontWeight: 700, marginBottom: 12 },
  h2: { fontSize: 14, fontWeight: 700, marginTop: 8, marginBottom: 8, paddingBottom: 4, borderBottomWidth: 1, borderBottomColor: LINE },
  paragraph: { marginBottom: 6 },
  flagged: { color: MUTED, fontSize: 9 },
  cite: { color: LINK, fontSize: 7, textDecoration: "none" },
  note: { color: MUTED, fontSize: 9, marginBottom: 6 },
  tocItem: { marginBottom: 6, color: INK, textDecoration: "none", fontSize: 11 },
  table: { borderWidth: 1, borderColor: LINE, borderRadius: 4, marginTop: 6, marginBottom: 10 },
  row: { flexDirection: "row", borderTopWidth: 1, borderTopColor: LINE },
  headRow: { flexDirection: "row", backgroundColor: SOFT },
  cell: { padding: 4, fontSize: 8.5 },
  headCell: { padding: 4, fontSize: 8, color: MUTED, fontWeight: 700 },
  link: { color: LINK, textDecoration: "none" },
  badge: { fontSize: 7.5, color: MUTED },
  source: { flexDirection: "row", marginBottom: 5, fontSize: 8.5 },
  sourceId: { width: 30, color: MUTED },
  footer: { position: "absolute", bottom: 24, left: 48, right: 48, fontSize: 8, color: MUTED },
});

/** Fontta olmayan karakterler (Noto Sans'ta → ve ≈ yok) */
const pdfText = (text: string) => text.replace(/→/g, "->").replace(/≈/g, "~");

function translators(locale: Locale) {
  const t = createTranslator({ locale, messages: MESSAGES[locale], namespace: "ReportPage" });
  const score = createTranslator({ locale, messages: MESSAGES[locale], namespace: "Score" });
  const format = createFormatter({ locale, timeZone: "Europe/Istanbul" });
  return { t, score, format };
}
type T = ReturnType<typeof translators>;

function Citations({ ids }: { ids: string[] }) {
  return (
    <>
      {ids.map((id) => (
        <Link key={id} src={`#src-${id}`} style={s.cite}>
          {` [${id}]`}
        </Link>
      ))}
    </>
  );
}

function Sentence({ sentence }: { sentence: ReportSentence }) {
  return (
    <>
      <Text style={sentence.flag ? s.flagged : undefined}>{`${sentence.flag ? "[!] " : ""}${pdfText(sentence.text)}`}</Text>
      <Citations ids={sentence.source_ids} />
      <Text> </Text>
    </>
  );
}

type Column = { label: string; flex: number };

function Table({ columns, rows }: { columns: Column[]; rows: React.ReactNode[][] }) {
  return (
    <View style={s.table}>
      <View style={s.headRow} fixed>
        {columns.map((c) => (
          <Text key={c.label} style={[s.headCell, { flex: c.flex }]}>
            {c.label}
          </Text>
        ))}
      </View>
      {rows.map((cells, i) => (
        <View key={i} style={s.row} wrap={false}>
          {cells.map((cell, j) => (
            <View key={j} style={[s.cell, { flex: columns[j].flex }]}>
              {cell}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

const plain = (value: string | null, fallback: string) => (
  <Text style={value ? undefined : { color: MUTED }}>{pdfText(value ?? fallback)}</Text>
);

const named = (name: string, url: string | null, sourceId: string) => (
  <Text>
    {url ? (
      <Link src={url} style={s.link}>
        {pdfText(name)}
      </Link>
    ) : (
      <Text style={{ fontWeight: 700 }}>{pdfText(name)}</Text>
    )}
    <Citations ids={[sourceId]} />
  </Text>
);

function SectionTables({ id, report, tr: { t, format } }: { id: string; report: FullReport; tr: T }) {
  if (id === "competitors") {
    if (!report.competitors.length) return <Text style={s.note}>{t("noCompetitors")}</Text>;
    return (
      <Table
        columns={[
          { label: t("table.name"), flex: 1.2 },
          { label: t("table.product"), flex: 1.4 },
          { label: t("table.price"), flex: 1 },
          { label: t("table.pricingModel"), flex: 1 },
          { label: t("table.difference"), flex: 1.6 },
        ]}
        rows={report.competitors.map((c) => [
          named(c.name, c.url, c.source_id),
          plain(c.product, t("notStated")),
          plain(c.price, t("notFound")),
          plain(c.pricing_model, t("notFound")),
          plain(c.difference, t("notStated")),
        ])}
      />
    );
  }
  if (id === "patents") {
    if (!report.patents.length) return <Text style={s.note}>{t("noPatents")}</Text>;
    return (
      <Table
        columns={[
          { label: t("table.title"), flex: 1.8 },
          { label: t("table.patentNumber"), flex: 1 },
          { label: t("table.owner"), flex: 1 },
          { label: t("table.relevance"), flex: 1.8 },
        ]}
        rows={report.patents.map((p) => [
          named(p.title, p.url, p.source_id),
          plain(p.patent_number, t("notStated")),
          plain(p.owner, t("notStated")),
          plain(p.relevance, t("notStated")),
        ])}
      />
    );
  }
  if (id === "grants") {
    if (!report.grants.length) return <Text style={s.note}>{t("noGrants")}</Text>;
    return (
      <Table
        columns={[
          { label: t("table.program"), flex: 2 },
          { label: t("table.amount"), flex: 1.2 },
          { label: t("table.deadline"), flex: 1.2 },
        ]}
        rows={report.grants.map((g) => [
          named(g.program, g.url, g.source_id),
          plain(g.amount, t("notStated")),
          <View key="deadline">
            {plain(g.deadline, t("notStated"))}
            {!g.deadline_verified && <Text style={s.badge}>{`[!] ${t("verifyDate")}`}</Text>}
          </View>,
        ])}
      />
    );
  }
  if (id === "score") {
    const { score, items } = computeScore(report.scores);
    const percent = (w: number) => format.number(w, { style: "percent", maximumFractionDigits: 0 });
    return (
      <View>
        <Table
          columns={[
            { label: t("table.criterion"), flex: 1.1 },
            { label: t("table.value"), flex: 0.5 },
            { label: t("table.weight"), flex: 0.6 },
            { label: t("table.points"), flex: 0.5 },
            { label: t("table.rationale"), flex: 3 },
          ]}
          rows={[
            ...items.map((item) => {
              const entry = report.scores.find((x) => x.criterion === item.criterion)!;
              return [
                <Text key="c" style={{ fontWeight: 700 }}>{t(`criterion.${item.criterion}`)}</Text>,
                <Text key="v">{t("criterionValue", { value: item.value })}</Text>,
                <Text key="w">{percent(item.weight)}</Text>,
                <Text key="p">{format.number(item.points, { maximumFractionDigits: 1 })}</Text>,
                <Text key="r">
                  {pdfText(entry.rationale)}
                  <Citations ids={entry.source_ids} />
                </Text>,
              ];
            }),
            [
              <Text key="t" style={{ fontWeight: 700 }}>{t("total")}</Text>,
              <Text key="e" />,
              <Text key="e2" />,
              <Text key="s" style={{ fontWeight: 700 }}>{String(score)}</Text>,
              <Text key="e3" />,
            ],
          ]}
        />
        <Text style={{ marginBottom: 4 }}>{t("pdfDoc.formula")}</Text>
        <Text style={s.note}>{t("formulaNote")}</Text>
      </View>
    );
  }
  return null;
}

// ---------- Uygulama planı ve iletişim (yeni raporlarda) ----------

const plan = StyleSheet.create({
  phase: { borderWidth: 1, borderColor: LINE, borderRadius: 6, padding: 10, marginBottom: 10 },
  period: { fontSize: 8, color: LINK, fontWeight: 700, marginBottom: 2 },
  phaseTitle: { fontSize: 12, fontWeight: 700, marginBottom: 4 },
  label: { fontSize: 8.5, color: MUTED, fontWeight: 700, marginTop: 6, marginBottom: 2 },
  item: { flexDirection: "row", marginBottom: 2 },
  bullet: { width: 12, color: MUTED },
  h3: { fontSize: 11, fontWeight: 700, marginTop: 8, marginBottom: 4 },
  message: { borderWidth: 1, borderColor: LINE, borderRadius: 4, padding: 8, backgroundColor: SOFT },
});

function Items({ items, ordered = false }: { items: (ReportSentence | string)[]; ordered?: boolean }) {
  return (
    <View>
      {items.map((item, i) => (
        <View key={i} style={plan.item} wrap={false}>
          <Text style={plan.bullet}>{ordered ? `${i + 1}.` : "•"}</Text>
          <Text style={{ flex: 1 }}>
            {typeof item === "string" ? pdfText(item) : <Sentence sentence={item} />}
          </Text>
        </View>
      ))}
    </View>
  );
}

function RoadmapPdf({ report, tr: { t } }: { report: FullReport; tr: T }) {
  const roadmap = report.roadmap!;
  const grants = new Map(report.grants.map((g) => [g.program, g]));
  return (
    <View>
      {roadmap.phases.map((phase) => (
        <View key={phase.id} style={plan.phase} wrap={false}>
          <Text style={plan.period}>{t(`plan.period.${phase.id}`).toUpperCase()}</Text>
          <Text style={plan.phaseTitle}>{t(`plan.phase.${phase.id}`)}</Text>
          {phase.goal.length > 0 && (
            <Text>
              {phase.goal.map((sentence, i) => (
                <Sentence key={i} sentence={sentence} />
              ))}
            </Text>
          )}
          {phase.tasks.length > 0 && (
            <>
              <Text style={plan.label}>{t("plan.tasks")}</Text>
              <Items items={phase.tasks} />
            </>
          )}
          {phase.success_metrics.length > 0 && (
            <>
              <Text style={plan.label}>{`${t("plan.metrics")} (${t("plan.metricsNote")})`}</Text>
              <Items items={phase.success_metrics} />
            </>
          )}
          {phase.team.length > 0 && (
            <>
              <Text style={plan.label}>{t("plan.team")}</Text>
              <Text>{pdfText(phase.team.join(" · "))}</Text>
            </>
          )}
          {phase.risks.length > 0 && (
            <>
              <Text style={plan.label}>{t("plan.risks")}</Text>
              <Items items={phase.risks} />
            </>
          )}
          <Text style={plan.label}>{t("plan.budget")}</Text>
          {phase.budget.length > 0 ? (
            <Items items={phase.budget} />
          ) : (
            <Text style={{ color: MUTED }}>{t("plan.noBudget")}</Text>
          )}
          {phase.grants.length > 0 && (
            <>
              <Text style={plan.label}>{t("plan.grants")}</Text>
              {phase.grants.map((name) => {
                const grant = grants.get(name);
                const deadline = grant?.deadline ? t("plan.deadline", { date: grant.deadline }) : t("plan.noDeadline");
                return (
                  <Text key={name} style={{ marginBottom: 2 }}>
                    {grant ? named(name, grant.url, grant.source_id) : pdfText(name)}
                    <Text style={{ color: MUTED }}>{` · ${pdfText(deadline)}`}</Text>
                    {grant?.deadline && !grant.deadline_verified && (
                      <Text style={s.badge}>{` [!] ${t("verifyDate")}`}</Text>
                    )}
                  </Text>
                );
              })}
            </>
          )}
        </View>
      ))}
      {roadmap.mvp_features.length > 0 && (
        <View wrap={false}>
          <Text style={plan.h3}>{t("plan.mvpFeatures")}</Text>
          <Items items={roadmap.mvp_features} ordered />
        </View>
      )}
      {roadmap.deferred.length > 0 && (
        <View wrap={false}>
          <Text style={plan.h3}>{t("plan.deferred")}</Text>
          <Items items={roadmap.deferred} />
        </View>
      )}
    </View>
  );
}

function ContactsPdf({ report, tr: { t } }: { report: FullReport; tr: T }) {
  const contacts = report.contacts!;
  return (
    <View>
      <Text style={plan.h3}>{t("plan.institutions")}</Text>
      <Text style={s.note}>{t("plan.institutionsNote")}</Text>
      {contacts.institutions.length ? (
        <Table
          columns={[
            { label: t("plan.table.name"), flex: 1.5 },
            { label: t("plan.table.type"), flex: 1 },
            { label: t("plan.table.why"), flex: 2.6 },
            { label: t("plan.table.phase"), flex: 0.9 },
          ]}
          rows={contacts.institutions.map((inst) => [
            <View key="n">
              {officialUrl(inst.url) ? (
                <Link src={inst.url} style={s.link}>
                  {pdfText(inst.name)}
                </Link>
              ) : (
                <Text>{pdfText(inst.name)}</Text>
              )}
              <Text style={s.badge}>{officialUrl(inst.url) ? hostOf(inst.url) : t("plan.noOfficialSite")}</Text>
            </View>,
            <Text key="t">{t(`plan.institutionType.${inst.type}`)}</Text>,
            <Text key="w">
              {inst.why.map((sentence, i) => (
                <Sentence key={i} sentence={sentence} />
              ))}
            </Text>,
            <Text key="p">{`${t(`plan.phase.${inst.phase}`)}\n${t(`plan.period.${inst.phase}`)}`}</Text>,
          ])}
        />
      ) : (
        <Text style={s.note}>{t("plan.noInstitutions")}</Text>
      )}

      {contacts.roles.length > 0 && (
        <View>
          <Text style={plan.h3}>{t("plan.roles")}</Text>
          <Text style={s.note}>{t("plan.rolesNote")}</Text>
          {contacts.roles.map((role) => (
            <View key={role.role} style={{ marginBottom: 5 }} wrap={false}>
              <Text>
                <Text style={{ fontWeight: 700 }}>{pdfText(role.role)}</Text>
                <Text style={{ color: MUTED }}>{` · ${t(`plan.phase.${role.phase}`)}`}</Text>
              </Text>
              <Text style={{ color: MUTED }}>{pdfText(role.why)}</Text>
              <Link src={role.linkedin_url} style={[s.link, { fontSize: 8.5 }]}>
                {t("plan.linkedin", { role: role.search_keywords })}
              </Link>
            </View>
          ))}
        </View>
      )}

      {contacts.interview_questions.length > 0 && (
        <View wrap={false}>
          <Text style={plan.h3}>{t("plan.questions")}</Text>
          <Items items={contacts.interview_questions} ordered />
        </View>
      )}

      <View wrap={false}>
        <Text style={plan.h3}>{t("plan.message")}</Text>
        <Text style={s.note}>{t("plan.messageNote")}</Text>
        <Text style={plan.message}>{pdfText(contacts.first_message)}</Text>
      </View>
    </View>
  );
}

// ---------- İş modeli kanvası ve SWOT (her biri tek sayfa) ----------

const strat = StyleSheet.create({
  box: { borderWidth: 1, borderColor: LINE, padding: 6 },
  boxTitle: { fontSize: 8.5, fontWeight: 700, marginBottom: 4 },
  boxNumber: { color: LINK },
  item: { marginBottom: 3, fontSize: 7.5, lineHeight: 1.35 },
  assumption: { color: MUTED, fontSize: 7 },
  badge: { fontSize: 6, color: MUTED, fontWeight: 700 },
  empty: { fontSize: 7, color: MUTED },
  quadrant: { width: "48.5%", borderLeftWidth: 3, borderRadius: 4, padding: 10, marginBottom: 10 },
  quadrantTitle: { fontSize: 12, fontWeight: 700, marginBottom: 2 },
});

function StrategyItems({ items, tr: { t }, size = 7.5 }: { items: StrategyItem[]; tr: T; size?: number }) {
  if (!items.length) return <Text style={strat.empty}>{t("strategy.empty")}</Text>;
  return (
    <View>
      {items.map((item, i) => (
        <Text key={i} style={[strat.item, { fontSize: size }, item.assumption ? [strat.assumption, { fontSize: size - 0.5 }] : {}]}>
          {item.assumption && <Text style={strat.badge}>{`${t("strategy.assumption").toUpperCase()}  `}</Text>}
          <Sentence sentence={item} />
        </Text>
      ))}
    </View>
  );
}

function CanvasBox({
  id,
  n,
  canvas,
  tr,
  style,
  size,
}: {
  id: LeanCanvasBoxId;
  n: number;
  canvas: LeanCanvas;
  tr: T;
  style?: Styles[string];
  size?: number;
}) {
  return (
    <View style={[strat.box, style ?? {}]}>
      <Text style={strat.boxTitle}>
        <Text style={strat.boxNumber}>{`${n}  `}</Text>
        {tr.t(`strategy.box.${id}`)}
      </Text>
      <StrategyItems items={canvas[id]} tr={tr} size={size} />
    </View>
  );
}

const BOX_NUMBER = Object.fromEntries(LeanCanvasBoxIdSchema.options.map((id, i) => [id, i + 1])) as Record<LeanCanvasBoxId, number>;

/** Yatay A4'te klasik yerleşim sığar mı? (kaba satır tahmini; sığmazsa dikey ızgara) */
export function canvasFitsLandscape(canvas: LeanCanvas): boolean {
  const lines = (id: LeanCanvasBoxId, charsPerLine: number) =>
    2 + canvas[id].reduce((sum, item) => sum + Math.ceil((item.text.length + 12) / charsPerLine) + 0.3, 0);
  const top = 32; // ~150pt genişlikte 7.5pt yazı
  const columns = [
    lines("problem", top),
    lines("solution", top) + lines("key_metrics", top),
    lines("unique_value_proposition", top),
    lines("unfair_advantage", top) + lines("channels", top),
    lines("customer_segments", top),
  ];
  const bottom = Math.max(lines("cost_structure", 80), lines("revenue_streams", 80));
  return Math.max(...columns) <= 30 && bottom <= 9;
}

function CanvasPdf({ canvas, tr }: { canvas: LeanCanvas; tr: T }) {
  const box = (id: LeanCanvasBoxId, style?: Styles[string], size?: number) => (
    <CanvasBox key={id} id={id} n={BOX_NUMBER[id]} canvas={canvas} tr={tr} style={style} size={size} />
  );
  if (canvasFitsLandscape(canvas)) {
    const col = { flex: 1 };
    return (
      <View style={{ flex: 1 }}>
        <View style={{ flexDirection: "row", flex: 1 }}>
          {box("problem", col)}
          <View style={col}>
            {box("solution", { flex: 1 })}
            {box("key_metrics", { flex: 1 })}
          </View>
          {box("unique_value_proposition", col)}
          <View style={col}>
            {box("unfair_advantage", { flex: 1 })}
            {box("channels", { flex: 1 })}
          </View>
          {box("customer_segments", col)}
        </View>
        <View style={{ flexDirection: "row" }}>
          {box("cost_structure", { flex: 1, minHeight: 90 })}
          {box("revenue_streams", { flex: 1, minHeight: 90 })}
        </View>
      </View>
    );
  }
  // Dikey ızgara: 3 x 3, kutular numara sırasıyla
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between" }}>
      {LeanCanvasBoxIdSchema.options.map((id) => box(id, { width: "32.6%", marginBottom: 5 }, 7))}
    </View>
  );
}

// Açık zemin için koyu tonlar ve çok açık arka planlar (yazdırılabilir)
const SWOT_PDF: Record<SwotQuadrantId, { line: string; bg: string; ink: string }> = {
  strengths: { line: "#059669", bg: "#ecfdf5", ink: "#047857" },
  weaknesses: { line: "#d97706", bg: "#fffbeb", ink: "#b45309" },
  opportunities: { line: "#0891b2", bg: "#ecfeff", ink: "#0e7490" },
  threats: { line: "#dc2626", bg: "#fef2f2", ink: "#b91c1c" },
};

function SwotPdf({ swot, tr }: { swot: Swot; tr: T }) {
  const { t } = tr;
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between" }}>
      {SwotQuadrantIdSchema.options.map((id) => (
        <View key={id} style={[strat.quadrant, { borderLeftColor: SWOT_PDF[id].line, backgroundColor: SWOT_PDF[id].bg }]}>
          <Text style={[strat.quadrantTitle, { color: SWOT_PDF[id].ink }]}>{t(`strategy.quadrant.${id}`)}</Text>
          <Text style={[s.badge, { marginBottom: 6 }]}>
            {id === "strengths" || id === "weaknesses" ? t("strategy.internal") : t("strategy.external")}
          </Text>
          <StrategyItems items={swot[id]} tr={tr} size={9} />
        </View>
      ))}
    </View>
  );
}

type ExtraSection = { id: "roadmap" | "contacts"; render: (tr: T) => React.ReactNode };

function ReportDocument({ report, locale }: { report: FullReportRecord; locale: Locale }) {
  const tr = translators(locale);
  const { t, score, format } = tr;
  const { content } = report;
  const date = format.dateTime(new Date(report.createdAt), { dateStyle: "long" });
  const band = score(`bands.${report.band}`);
  // Eski raporlarda ek bölümler yok
  const extras: ExtraSection[] = [
    ...(content.roadmap ? [{ id: "roadmap" as const, render: (x: T) => <RoadmapPdf report={content} tr={x} /> }] : []),
    ...(content.contacts ? [{ id: "contacts" as const, render: (x: T) => <ContactsPdf report={content} tr={x} /> }] : []),
  ];
  // Kanvas ve SWOT bölümlerden sonra, her biri kendi sayfasında
  const strategy = [
    ...(content.canvas ? [{ id: "canvas" as const, note: t("strategy.canvasNote") }] : []),
    ...(content.swot ? [{ id: "swot" as const, note: t("strategy.swotNote") }] : []),
  ];
  const strategyStart = content.sections.length + 1;
  const extrasStart = strategyStart + strategy.length;
  const bibliographyNumber = extrasStart + extras.length;
  const footer = (
    <Text style={s.footer} fixed>
      {pdfText(report.ideaTitle).slice(0, 80)}
    </Text>
  );

  return (
    <Document title={`${report.ideaTitle} - ${t("pdfDoc.cover")}`} author="Startup Research Agent" language={locale}>
      <Page size="A4" style={s.page}>
        <Text style={s.brand}>Startup Research Agent</Text>
        <Text style={s.coverKind}>{t("pdfDoc.cover")}</Text>
        <Text style={s.coverTitle}>{pdfText(report.ideaTitle)}</Text>
        <Text style={s.coverMeta}>{t("pdfDoc.date", { date })}</Text>
        <View style={s.scoreBox}>
          <Text style={s.scoreNumber}>{`${report.score}/100`}</Text>
          <Text style={{ color: MUTED }}>{t("pdfDoc.score", { score: report.score, band })}</Text>
        </View>
      </Page>

      <Page size="A4" style={s.page}>
        <Text style={s.h1}>{t("toc")}</Text>
        {content.sections.map((section, i) => (
          <Link key={section.id} src={`#section-${section.id}`} style={s.tocItem}>
            {`${i + 1}. ${t(`sections.${section.id}`)}`}
          </Link>
        ))}
        {[...strategy, ...extras].map((extra, i) => (
          <Link key={extra.id} src={`#section-${extra.id}`} style={s.tocItem}>
            {`${strategyStart + i}. ${t(`sections.${extra.id}`)}`}
          </Link>
        ))}
        <Link src="#bibliography" style={s.tocItem}>
          {`${bibliographyNumber}. ${t("bibliography")}`}
        </Link>
        <Text style={[s.note, { marginTop: 16 }]}>{t("flaggedNote", { count: content.source_check.flagged })}</Text>
        {content.source_check.flagged > 0 && <Text style={s.note}>{t("pdfDoc.flaggedLegend")}</Text>}
      </Page>

      <Page size="A4" style={s.page} wrap>
        {footer}
        {content.sections.map((section, i) => (
          <View key={section.id} id={`section-${section.id}`} style={{ marginBottom: 14 }}>
            <Text style={s.h2} minPresenceAhead={60}>{`${i + 1}. ${t(`sections.${section.id}`)}`}</Text>
            {section.paragraphs.length === 0 && section.id !== "score" && <Text style={s.note}>{t("noText")}</Text>}
            {section.paragraphs.map((paragraph, j) => (
              <Text key={j} style={s.paragraph}>
                {paragraph.map((sentence, k) => (
                  <Sentence key={k} sentence={sentence} />
                ))}
              </Text>
            ))}
            <SectionTables id={section.id} report={content} tr={tr} />
          </View>
        ))}
      </Page>

      {strategy.map((section, i) => {
        // Kanvas klasik yerleşimle yatay sayfaya sığmazsa dikey ızgara
        const landscape = section.id === "canvas" && canvasFitsLandscape(content.canvas!);
        return (
          <Page
            key={section.id}
            size="A4"
            orientation={landscape ? "landscape" : "portrait"}
            style={[s.page, landscape ? { paddingHorizontal: 36, paddingTop: 36, paddingBottom: 44 } : {}]}
          >
            {footer}
            <View id={`section-${section.id}`} style={{ flex: 1 }} wrap={false}>
              <Text style={s.h2}>{`${strategyStart + i}. ${t(`sections.${section.id}`)}`}</Text>
              <Text style={s.note}>{section.note}</Text>
              {section.id === "canvas" ? <CanvasPdf canvas={content.canvas!} tr={tr} /> : <SwotPdf swot={content.swot!} tr={tr} />}
            </View>
          </Page>
        );
      })}

      <Page size="A4" style={s.page} wrap>
        {footer}
        {extras.map((extra, i) => (
          <View key={extra.id} id={`section-${extra.id}`} style={{ marginBottom: 14 }}>
            <Text style={s.h2} minPresenceAhead={60}>
              {`${extrasStart + i}. ${t(`sections.${extra.id}`)}`}
            </Text>
            {extra.render(tr)}
          </View>
        ))}

        <View id="bibliography" break={extras.length > 0}>
          <Text style={s.h2}>{`${bibliographyNumber}. ${t("bibliography")}`}</Text>
          {content.sources.map((source) => (
            <View key={source.id} id={`src-${source.id}`} style={s.source} wrap={false}>
              <Text style={s.sourceId}>{`[${source.id}]`}</Text>
              <View style={{ flex: 1 }}>
                <Link src={source.url} style={s.link}>
                  {pdfText(source.title)}
                </Link>
                <Text style={{ color: MUTED }}>
                  {`${hostOf(source.url)} · ${t("accessed", { date: format.dateTime(new Date(source.accessed_at), { dateStyle: "medium" }) })}`}
                </Text>
              </View>
            </View>
          ))}
        </View>

      </Page>
    </Document>
  );
}

/** Raporun PDF'ini üretir (etiketler raporun dilinde). */
export function renderReportPdf(report: FullReportRecord): Promise<Buffer> {
  return renderToBuffer(<ReportDocument report={report} locale={report.content.language} />);
}
