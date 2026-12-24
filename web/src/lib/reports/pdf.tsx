import "server-only";
import {
  Circle,
  Document,
  Link,
  Page,
  Path,
  renderToBuffer,
  StyleSheet,
  Svg,
  Text,
  View,
  type Styles,
} from "@react-pdf/renderer";
import { createFormatter, createTranslator } from "next-intl";
import { computeScore, reportWeights } from "@sra/agents/score";
import { regionOf } from "@/lib/market-region";
import {
  LeanCanvasBoxIdSchema,
  sourceTier,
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
import es from "../../../messages/es.json";
import ru from "../../../messages/ru.json";
import tr from "../../../messages/tr.json";
import { hostOf, type FullReportRecord } from "@/lib/reports/full";
import { reportHighlights } from "@/lib/reports/highlights";
import { officialUrl } from "@/lib/reports/links";
import { annotateFullReport, flaggedClaims, sentenceMarks } from "@/lib/reports/plausibility";
import { PDF_FONT_FAMILY, preparePdfFonts } from "@/lib/reports/pdf-fonts";
import { pdfText, ringArc, samePages, shortUrl, type SectionPages } from "@/lib/reports/pdf-layout";
import { getScoreBand, type ScoreBand } from "@/lib/score";

// Detaylı raporun PDF'i (@react-pdf/renderer). Açık zemin, yazdırılabilir.
//   Kapak: fikir, tarih, puan halkası + bant, öneri, 3 risk, 3 kilit bulgu.
//   İçindekiler: sayfa numaralı. react-pdf ileri referans bilmediği için belge
//   iki geçişte üretilir: ilki bölüm sayfalarını ölçer, ikincisi yazar.
//   Bölümler akışta (başlık sayfa sonunda yalnız kalmaz); kanvas ve SWOT kendi
//   sayfalarında; tablolarda başlık her sayfada tekrar eder, satır bölünmez.
//   Altbilgi: fikir adı ve "x / y". Üstbilgi yok.
// Etiketler raporun dilinde (tr.json / en.json), metinler rapordan aynen; yeni
// sayı üretilmez. Türkçe karakterler için Noto Sans TTF gömülür (public/fonts).

// es/ru: sadece mobilin ve PDF'in kullandığı alanlar (web arayüzü tr/en, bkz. i18n/routing.ts)
const MESSAGES = { tr, en, es, ru } as const;
type Locale = keyof typeof MESSAGES;

const INK = "#111827";
const MUTED = "#4b5563";
const FAINT = "#6b7280";
const LINE = "#d1d5db";
const HAIRLINE = "#e5e7eb";
const SOFT = "#f3f4f6";
const LINK = "#0e7490";
const WARN = "#92400e";
const WARN_BG = "#fef3c7";
const MISSING = "#b91c1c";

// Açık zeminde okunur puan renkleri (renk her yerde yazıyla birlikte)
const BAND: Record<ScoreBand, string> = { good: "#047857", medium: "#b45309", weak: "#b91c1c" };

const s = StyleSheet.create({
  page: { paddingTop: 48, paddingBottom: 60, paddingHorizontal: 48, fontFamily: PDF_FONT_FAMILY, fontSize: 10, color: INK, lineHeight: 1.5 },
  footer: {
    position: "absolute",
    bottom: 26,
    left: 48,
    right: 48,
    paddingTop: 6,
    paddingRight: 60,
    borderTopWidth: 0.5,
    borderTopColor: LINE,
    fontSize: 8,
    color: FAINT,
  },
  footerPage: { position: "absolute", bottom: 34, right: 48, width: 56 },
  // Sayfadan miras kalan lineHeight, render ile üretilen Text'i hiç çizdirmiyor
  footerPageText: { fontSize: 8, lineHeight: 1, color: FAINT, textAlign: "right" },
  brand: { fontSize: 9, color: FAINT, marginBottom: 44 },
  coverKind: { fontSize: 10.5, color: LINK, fontWeight: 700, marginBottom: 6 },
  coverTitle: { fontSize: 27, fontWeight: 700, lineHeight: 1.2, marginBottom: 8 },
  coverMeta: { fontSize: 10.5, color: MUTED, marginBottom: 26 },
  coverScore: { flexDirection: "row", alignItems: "center", gap: 22, paddingVertical: 18, borderTopWidth: 1, borderBottomWidth: 1, borderColor: LINE, marginBottom: 22 },
  ring: { width: 92, height: 92, position: "relative" },
  ringValue: { position: "absolute", top: 25, left: 0, right: 0, textAlign: "center", fontSize: 24, fontWeight: 700, lineHeight: 1.1 },
  ringMax: { position: "absolute", top: 55, left: 0, right: 0, textAlign: "center", fontSize: 8, color: MUTED },
  label: { fontSize: 9, color: MUTED, fontWeight: 700, marginBottom: 3 },
  verdict: { fontSize: 12, fontWeight: 700, lineHeight: 1.4 },
  coverLists: { flexDirection: "row", gap: 24 },
  coverListTitle: { fontSize: 11.5, fontWeight: 700, marginBottom: 8 },
  coverItem: { flexDirection: "row", gap: 6, marginBottom: 8, fontSize: 9, lineHeight: 1.45 },
  h1: { fontSize: 20, fontWeight: 700, marginBottom: 16 },
  h2: { fontSize: 15, fontWeight: 700, lineHeight: 1.3, marginTop: 16, marginBottom: 8 },
  paragraph: { marginBottom: 8 },
  flagged: { color: FAINT, fontSize: 9 },
  plausibilityMark: { color: "#b45309", fontSize: 8 },
  cite: { color: LINK, fontSize: 7.5, textDecoration: "none" },
  note: { color: MUTED, fontSize: 9, marginBottom: 6 },
  tocRow: { flexDirection: "row", justifyContent: "space-between", paddingVertical: 6, borderBottomWidth: 0.5, borderBottomColor: HAIRLINE, fontSize: 11 },
  tocLink: { color: INK, textDecoration: "none" },
  table: { marginTop: 6, marginBottom: 12 },
  row: { flexDirection: "row", borderBottomWidth: 0.5, borderBottomColor: HAIRLINE },
  headRow: { flexDirection: "row", backgroundColor: SOFT, borderBottomWidth: 0.75, borderBottomColor: LINE },
  cell: { paddingVertical: 5, paddingHorizontal: 4, fontSize: 8.5, lineHeight: 1.4 },
  headCell: { paddingVertical: 5, paddingHorizontal: 4, fontSize: 8, color: MUTED, fontWeight: 700 },
  link: { color: LINK, textDecoration: "none" },
  host: { fontSize: 7.5, color: FAINT },
  missing: { color: MISSING, fontWeight: 700 },
  warn: { color: WARN, backgroundColor: WARN_BG, fontSize: 7.5, fontWeight: 700, paddingHorizontal: 3, marginTop: 2, alignSelf: "flex-start" },
  track: { flex: 1, height: 4, borderRadius: 2, backgroundColor: HAIRLINE },
  source: { flexDirection: "row", paddingVertical: 4, borderBottomWidth: 0.5, borderBottomColor: HAIRLINE, fontSize: 8.5, lineHeight: 1.35 },
  sourceId: { width: 30, color: FAINT },
});

function translators(locale: Locale) {
  const t = createTranslator({ locale, messages: MESSAGES[locale], namespace: "ReportPage" });
  const score = createTranslator({ locale, messages: MESSAGES[locale], namespace: "Score" });
  const plausibility = createTranslator({ locale, messages: MESSAGES[locale], namespace: "Plausibility" });
  const tier = createTranslator({ locale, messages: MESSAGES[locale], namespace: "SourceTier" });
  const region = createTranslator({ locale, messages: MESSAGES[locale], namespace: "MarketRegion" });
  const format = createFormatter({ locale, timeZone: "Europe/Istanbul" });
  return { t, score, plausibility, tier, region, format };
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
  // Rakam makullük kontrolünde işaretli: "[?]" (açıklaması içindekiler sayfasında)
  const marked = sentenceMarks(sentence).length > 0;
  return (
    <>
      <Text style={sentence.flag ? s.flagged : undefined}>{`${sentence.flag ? "[!] " : ""}${pdfText(sentence.text)}`}</Text>
      {marked && <Text style={s.plausibilityMark}>{" [?]"}</Text>}
      <Citations ids={sentence.source_ids} />
      <Text> </Text>
    </>
  );
}

/** Rakam makullük kontrolünün özeti (içindekiler sayfasında); eski raporlarda hiçbir şey */
function PlausibilityPdf({ report, tr: { plausibility: p } }: { report: FullReport; tr: T }) {
  const check = report.plausibility;
  if (!check || check.claims.length === 0) return null;
  const flagged = flaggedClaims(check);
  if (!flagged.length) return <Text style={[s.note, { marginTop: 10 }]}>{p("allClear", { count: check.claims.length })}</Text>;
  return (
    <View style={{ marginTop: 10 }}>
      <Text style={[s.note, { color: "#b45309" }]}>{`[?] ${p("summary", { count: flagged.length })}`}</Text>
      <Text style={s.note}>{p("summaryDetail")}</Text>
      {(check.model_step === "skipped_budget" || check.model_step === "failed") && (
        <Text style={s.note}>{p(`modelStep.${check.model_step}`)}</Text>
      )}
      {flagged.map((claim) => (
        <Text key={claim.id} style={s.note}>
          {`• ${pdfText(claim.quote)} (${p(`status.${claim.status}`)}): ${claim.reasons.map((r) => p(`reasons.${r}`)).join(" ")}${
            claim.note && check.language === report.language ? ` ${pdfText(claim.note)}` : ""
          }`}
        </Text>
      ))}
    </View>
  );
}

type Column = { label: string; flex: number; numeric?: boolean };

/** Başlık satırı her sayfada tekrar eder; satırlar sayfa arasında bölünmez */
function Table({ columns, rows }: { columns: Column[]; rows: React.ReactNode[][] }) {
  return (
    <View style={s.table}>
      <View style={s.headRow} fixed minPresenceAhead={36}>
        {columns.map((c) => (
          <Text key={c.label} style={[s.headCell, { flex: c.flex }, c.numeric ? { textAlign: "right" } : {}]}>
            {c.label}
          </Text>
        ))}
      </View>
      {rows.map((cells, i) => (
        <View key={i} style={s.row} wrap={false}>
          {cells.map((cell, j) => (
            <View key={j} style={[s.cell, { flex: columns[j].flex }, columns[j].numeric ? { textAlign: "right" } : {}]}>
              {cell}
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}

const plain = (value: string | null, fallback: string) => (
  <Text style={value ? undefined : { color: FAINT }}>{pdfText(value ?? fallback)}</Text>
);

/** "Bulunamadı": renk + metin */
const orMissing = (value: string | null, label: string) =>
  value ? <Text>{pdfText(value)}</Text> : <Text style={s.missing}>{label}</Text>;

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

function CriterionBar({ value, label }: { value: number; label: string }) {
  const color = BAND[getScoreBand(((value - 1) / 4) * 100)];
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 4, marginTop: 3 }}>
      <View style={s.track}>
        <View style={{ width: `${(value / 5) * 100}%`, height: 4, borderRadius: 2, backgroundColor: color }} />
      </View>
      <Text style={{ fontWeight: 700, lineHeight: 1 }}>{label}</Text>
    </View>
  );
}

function SectionTables({ id, report, tr: { t, format } }: { id: string; report: FullReport; tr: T }) {
  if (id === "competitors") {
    if (!report.competitors.length) return <Text style={s.note}>{t("noCompetitors")}</Text>;
    return (
      <Table
        columns={[
          { label: t("table.name"), flex: 1.2 },
          { label: t("table.product"), flex: 1.4 },
          { label: t("table.price"), flex: 1, numeric: true },
          { label: t("table.pricingModel"), flex: 1 },
          { label: t("table.difference"), flex: 1.6 },
        ]}
        rows={report.competitors.map((c) => [
          named(c.name, c.url, c.source_id),
          plain(c.product, t("notStated")),
          orMissing(c.price, t("notFound")),
          orMissing(c.pricing_model, t("notFound")),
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
          { label: t("table.patentNumber"), flex: 1.1 },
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
    // Eski duyurular (kod işaretler): tablo dışında tek kısa satır, puana girmez
    const stale = report.stale_grants?.length ? (
      <Text style={s.note}>
        {`${t("staleGrants")}: ${report.stale_grants.map((g) => `${pdfText(g.program)} [${g.source_id}]`).join(", ")}`}
      </Text>
    ) : null;
    if (!report.grants.length) {
      return (
        <View>
          <Text style={s.note}>{t("noGrants")}</Text>
          {stale}
        </View>
      );
    }
    return (
      <View>
        <Table
          columns={[
            { label: t("table.program"), flex: 2 },
            { label: t("table.amount"), flex: 1.2, numeric: true },
            { label: t("table.deadline"), flex: 1.3 },
          ]}
          rows={report.grants.map((g) => [
            named(g.program, g.url, g.source_id),
            plain(g.amount, t("notStated")),
            <View key="deadline">
              {plain(g.deadline, t("notStated"))}
              {!g.deadline_verified && <Text style={s.warn}>{t("verifyDate")}</Text>}
            </View>,
          ])}
        />
        {stale}
      </View>
    );
  }
  if (id === "score") {
    const { score, items } = computeScore(report.scores, reportWeights(report));
    const percent = (w: number) => format.number(w, { style: "percent", maximumFractionDigits: 0 });
    const points = (p: number) => format.number(p, { maximumFractionDigits: 1 });
    return (
      <View>
        <Table
          columns={[
            { label: t("table.criterion"), flex: 1.15 },
            { label: t("table.value"), flex: 1 },
            { label: t("table.weight"), flex: 0.6, numeric: true },
            { label: t("table.points"), flex: 0.55, numeric: true },
            { label: t("table.rationale"), flex: 2.9 },
          ]}
          rows={[
            ...items.map((item) => {
              const entry = report.scores.find((x) => x.criterion === item.criterion)!;
              return [
                <Text key="c" style={{ fontWeight: 700 }}>{t(`criterion.${item.criterion}`)}</Text>,
                <CriterionBar key="v" value={item.value} label={t("criterionValue", { value: item.value })} />,
                <Text key="w">{percent(item.weight)}</Text>,
                <Text key="p">{points(item.points)}</Text>,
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
        <Text style={{ fontSize: 9, marginBottom: 4 }}>
          {t("formula", { sum: items.map((item) => points(item.points)).join(" + "), total: score })}
        </Text>
        <Text style={s.note}>{t("formulaNote")}</Text>
      </View>
    );
  }
  return null;
}

// ---------- Uygulama planı ve iletişim (yeni raporlarda) ----------

const plan = StyleSheet.create({
  phase: { borderWidth: 0.75, borderColor: LINE, borderLeftWidth: 3, borderLeftColor: LINK, borderRadius: 4, padding: 10, marginBottom: 10 },
  period: { fontSize: 8.5, color: MUTED, marginBottom: 1 },
  phaseTitle: { fontSize: 12.5, fontWeight: 700, marginBottom: 4 },
  columns: { flexDirection: "row", gap: 14 },
  column: { flex: 1 },
  label: { fontSize: 8.5, color: MUTED, fontWeight: 700, marginTop: 6, marginBottom: 2 },
  item: { flexDirection: "row", marginBottom: 2 },
  bullet: { width: 11, color: FAINT },
  h3: { fontSize: 11, fontWeight: 700, marginTop: 10, marginBottom: 4 },
  message: { borderLeftWidth: 2, borderLeftColor: LINE, paddingLeft: 8 },
});

function Items({ items, ordered = false, size }: { items: (ReportSentence | string)[]; ordered?: boolean; size?: number }) {
  return (
    <View style={size ? { fontSize: size, lineHeight: 1.4 } : undefined}>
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
      {roadmap.phases.map((phase, index) => (
        <View key={phase.id} style={plan.phase} wrap={false}>
          <Text style={plan.period}>{t(`plan.period.${phase.id}`)}</Text>
          <Text style={plan.phaseTitle}>{`${index + 1}. ${t(`plan.phase.${phase.id}`)}`}</Text>
          {phase.goal.length > 0 && (
            <Text style={{ fontSize: 9.5 }}>
              {phase.goal.map((sentence, i) => (
                <Sentence key={i} sentence={sentence} />
              ))}
            </Text>
          )}
          <View style={plan.columns}>
            <View style={plan.column}>
              {phase.tasks.length > 0 && (
                <>
                  <Text style={plan.label}>{t("plan.tasks")}</Text>
                  <Items items={phase.tasks} size={8.5} />
                </>
              )}
              {phase.team.length > 0 && (
                <>
                  <Text style={plan.label}>{t("plan.team")}</Text>
                  <Text style={{ fontSize: 8.5 }}>{pdfText(phase.team.join(" · "))}</Text>
                </>
              )}
            </View>
            <View style={plan.column}>
              {phase.success_metrics.length > 0 && (
                <>
                  <Text style={plan.label}>{`${t("plan.metrics")} (${t("plan.metricsNote")})`}</Text>
                  <Items items={phase.success_metrics} size={8.5} />
                </>
              )}
              {phase.risks.length > 0 && (
                <>
                  <Text style={plan.label}>{t("plan.risks")}</Text>
                  <Items items={phase.risks} size={8.5} />
                </>
              )}
              <Text style={plan.label}>{t("plan.budget")}</Text>
              {phase.budget.length > 0 ? (
                <Items items={phase.budget} size={8.5} />
              ) : (
                <Text style={{ color: FAINT, fontSize: 8.5 }}>{t("plan.noBudget")}</Text>
              )}
            </View>
          </View>
          {phase.grants.length > 0 && (
            <>
              <Text style={plan.label}>{t("plan.grants")}</Text>
              {phase.grants.map((name) => {
                const grant = grants.get(name);
                const deadline = grant?.deadline ? t("plan.deadline", { date: grant.deadline }) : t("plan.noDeadline");
                return (
                  <Text key={name} style={{ marginBottom: 2, fontSize: 8.5 }}>
                    {grant ? named(name, grant.url, grant.source_id) : pdfText(name)}
                    <Text style={{ color: MUTED }}>{` · ${pdfText(deadline)}`}</Text>
                    {grant?.deadline && !grant.deadline_verified && (
                      <Text style={{ color: WARN, fontWeight: 700 }}>{` · ${t("verifyDate")}`}</Text>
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
      <Text style={plan.h3} minPresenceAhead={60}>{t("plan.institutions")}</Text>
      <Text style={s.note}>{t("plan.institutionsNote")}</Text>
      {contacts.institutions.length ? (
        <Table
          columns={[
            { label: t("plan.table.name"), flex: 1.5 },
            { label: t("plan.table.type"), flex: 1 },
            { label: t("plan.table.why"), flex: 2.6 },
            { label: t("plan.table.phase"), flex: 0.9 },
          ]}
          rows={contacts.institutions.map((inst) => {
            const url = officialUrl(inst.url);
            return [
              <View key="n">
                {url ? (
                  <Link src={url} style={s.link}>
                    {pdfText(inst.name)}
                  </Link>
                ) : (
                  <Text style={{ fontWeight: 700 }}>{pdfText(inst.name)}</Text>
                )}
                {url ? (
                  <Text style={s.host}>{hostOf(url)}</Text>
                ) : (
                  <Text style={[s.missing, { fontSize: 7.5 }]}>{t("plan.noOfficialSite")}</Text>
                )}
              </View>,
              <Text key="t">{t(`plan.institutionType.${inst.type}`)}</Text>,
              <Text key="w">
                {inst.why.map((sentence, i) => (
                  <Sentence key={i} sentence={sentence} />
                ))}
              </Text>,
              <Text key="p">{`${t(`plan.phase.${inst.phase}`)}\n${t(`plan.period.${inst.phase}`)}`}</Text>,
            ];
          })}
        />
      ) : (
        <Text style={s.note}>{t("plan.noInstitutions")}</Text>
      )}

      {contacts.roles.length > 0 && (
        <View>
          <Text style={plan.h3} minPresenceAhead={60}>{t("plan.roles")}</Text>
          <Text style={s.note}>{t("plan.rolesNote")}</Text>
          {contacts.roles.map((role) => (
            <View key={role.role} style={{ marginBottom: 6 }} wrap={false}>
              <Text>
                <Text style={{ fontWeight: 700 }}>{pdfText(role.role)}</Text>
                <Text style={{ color: MUTED }}>{` · ${t(`plan.phase.${role.phase}`)}`}</Text>
              </Text>
              <Text style={{ color: MUTED, fontSize: 9 }}>{pdfText(role.why)}</Text>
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

// ---------- İş modeli kanvası ve SWOT (her biri kendi sayfasında) ----------

const strat = StyleSheet.create({
  box: { borderWidth: 0.75, borderColor: LINE, padding: 6 },
  boxTitle: { fontSize: 8.5, fontWeight: 700, marginBottom: 4 },
  boxNumber: { color: LINK },
  item: { marginBottom: 3, fontSize: 7.5, lineHeight: 1.35 },
  assumption: { color: FAINT },
  badge: { color: FAINT, backgroundColor: SOFT, fontWeight: 700 },
  empty: { fontSize: 7, color: FAINT },
  quadrant: { width: "48.5%", borderLeftWidth: 3, borderRadius: 4, padding: 10, marginBottom: 10 },
  quadrantTitle: { fontSize: 12, fontWeight: 700, marginBottom: 2 },
});

function StrategyItems({ items, tr: { t }, size = 7.5 }: { items: StrategyItem[]; tr: T; size?: number }) {
  if (!items.length) return <Text style={strat.empty}>{t("strategy.empty")}</Text>;
  return (
    <View>
      {items.map((item, i) => (
        <Text key={i} style={[strat.item, { fontSize: size }, item.assumption ? strat.assumption : {}]}>
          {item.assumption && <Text style={[strat.badge, { fontSize: size - 1 }]}>{` ${t("strategy.assumption")} `}</Text>}
          {item.assumption && <Text> </Text>}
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
          <Text style={[s.host, { marginBottom: 6 }]}>
            {id === "strengths" || id === "weaknesses" ? t("strategy.internal") : t("strategy.external")}
          </Text>
          <StrategyItems items={swot[id]} tr={tr} size={9} />
        </View>
      ))}
    </View>
  );
}

// ---------- Kapak, başlıklar, altbilgi ----------

function ScoreRing({ score, color }: { score: number; color: string }) {
  const size = 92;
  const center = size / 2;
  const radius = 40;
  const arc = ringArc(score, center, radius);
  return (
    <View style={s.ring}>
      <Svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        {score >= 100 ? (
          <Circle cx={center} cy={center} r={radius} stroke={color} strokeWidth={7} fill="none" />
        ) : (
          <>
            <Circle cx={center} cy={center} r={radius} stroke={HAIRLINE} strokeWidth={7} fill="none" />
            {arc && <Path d={arc} stroke={color} strokeWidth={7} strokeLinecap="round" fill="none" />}
          </>
        )}
      </Svg>
      <Text style={s.ringValue}>{String(score)}</Text>
      <Text style={s.ringMax}>/100</Text>
    </View>
  );
}

function CoverList({ title, items, marker }: { title: string; items: ReportSentence[]; marker?: string }) {
  return (
    <View style={{ flex: 1 }}>
      <Text style={s.coverListTitle}>{title}</Text>
      {items.map((item, i) => (
        <View key={i} style={s.coverItem} wrap={false}>
          <Text style={{ width: 10, color: marker ?? FAINT, fontWeight: 700 }}>{marker ? "!" : String(i + 1)}</Text>
          <Text style={{ flex: 1 }}>
            <Sentence sentence={item} />
          </Text>
        </View>
      ))}
    </View>
  );
}

function Cover({ report, tr }: { report: FullReportRecord; tr: T }) {
  const { t, score, format } = tr;
  const { verdict, risks, findings } = reportHighlights(report.content);
  const reportRegion = regionOf(report.content.region);
  const color = BAND[report.band];
  return (
    <View>
      <Text style={s.brand}>Startup Research Agent</Text>
      <Text style={s.coverKind}>{t("pdfDoc.cover")}</Text>
      <Text style={s.coverTitle}>{pdfText(report.ideaTitle)}</Text>
      <Text style={s.coverMeta}>{t("pdfDoc.date", { date: format.dateTime(new Date(report.createdAt), { dateStyle: "long" }) })}</Text>
      {/* Hedef pazar bölgesi ve para birimi (eski rapor: TR / TRY); bölge notları */}
      <Text style={s.coverMeta}>
        {tr.region("reportLine", { region: tr.region(`options.${reportRegion.code}`), currency: reportRegion.currency })}
      </Text>
      {(report.content.region_notes ?? []).map((note, i) => (
        <Text key={i} style={s.coverMeta}>{`${tr.region("notesTitle")}: ${pdfText(note)}`}</Text>
      ))}
      <View style={s.coverScore}>
        <View style={{ alignItems: "center", gap: 4 }}>
          <ScoreRing score={report.score} color={color} />
          <Text style={{ fontSize: 10, fontWeight: 700, color }}>{score(`bands.${report.band}`)}</Text>
        </View>
        <View style={{ flex: 1 }}>
          <Text style={s.label}>{score("label")}</Text>
          {verdict && (
            <>
              <Text style={[s.label, { marginTop: 4 }]}>{t("hero.verdict")}</Text>
              <Text style={s.verdict}>
                <Sentence sentence={verdict} />
              </Text>
            </>
          )}
        </View>
      </View>
      <View style={s.coverLists}>
        {risks.length > 0 && <CoverList title={t("hero.risks")} items={risks} marker={WARN} />}
        {findings.length > 0 && <CoverList title={t("hero.findings")} items={findings} />}
      </View>
    </View>
  );
}

/** Bölüm başlığı: sayfa sonunda yalnız kalmaz; hemen ardındaki işaret sayfasını ölçer */
function Heading({ id, title, onPage }: { id: string; title: string; onPage: (id: string, page: number) => void }) {
  return (
    <View wrap={false} minPresenceAhead={72}>
      <Text style={s.h2}>{title}</Text>
      <View
        render={({ pageNumber }) => {
          onPage(id, pageNumber);
          return null;
        }}
      />
    </View>
  );
}

function Footer({ title, landscape = false }: { title: string; landscape?: boolean }) {
  return (
    <>
      <Text style={[s.footer, landscape ? { left: 36, right: 36, bottom: 18 } : {}]} fixed>
        {pdfText(title).slice(0, 80)}
      </Text>
      <View
        style={[s.footerPage, landscape ? { right: 36, bottom: 26 } : {}]}
        fixed
        render={(props) => {
          // View tipi totalPages'i bildirmiyor; çalışma anında geliyor
          const { pageNumber, totalPages } = props as typeof props & { totalPages: number };
          return <Text style={s.footerPageText}>{`${pageNumber} / ${totalPages}`}</Text>;
        }}
      />
    </>
  );
}

type ExtraSection = { id: "roadmap" | "contacts"; render: (tr: T) => React.ReactNode };

function ReportDocument({
  report,
  locale,
  pages,
  onPage,
}: {
  report: FullReportRecord;
  locale: Locale;
  /** Bir önceki geçişte ölçülen bölüm sayfaları (ilk geçişte boş) */
  pages: SectionPages;
  onPage: (id: string, page: number) => void;
}) {
  const tr = translators(locale);
  const { t, format } = tr;
  const { content } = report;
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
  const toc = [
    ...content.sections.map((section) => ({ anchor: `section-${section.id}`, label: t(`sections.${section.id}`) })),
    ...[...strategy, ...extras].map((extra) => ({ anchor: `section-${extra.id}`, label: t(`sections.${extra.id}`) })),
    { anchor: "bibliography", label: t("bibliography") },
  ];
  const footer = <Footer title={report.ideaTitle} />;

  return (
    <Document title={`${pdfText(report.ideaTitle)} - ${t("pdfDoc.cover")}`} author="Startup Research Agent" language={locale}>
      <Page size="A4" style={s.page}>
        {footer}
        <Cover report={report} tr={tr} />
      </Page>

      <Page size="A4" style={s.page}>
        {footer}
        <Text style={s.h1}>{t("toc")}</Text>
        {toc.map((item, i) => (
          <View key={item.anchor} style={s.tocRow}>
            <Link src={`#${item.anchor}`} style={s.tocLink}>
              {`${i + 1}. ${item.label}`}
            </Link>
            <Link src={`#${item.anchor}`} style={s.tocLink}>
              {String(pages[item.anchor] ?? "")}
            </Link>
          </View>
        ))}
        <Text style={[s.note, { marginTop: 16 }]}>{t("flaggedNote", { count: content.source_check.flagged })}</Text>
        {content.source_check.flagged > 0 && <Text style={s.note}>{t("pdfDoc.flaggedLegend")}</Text>}
        <PlausibilityPdf report={content} tr={tr} />
      </Page>

      <Page size="A4" style={s.page} wrap>
        {footer}
        {content.sections.map((section, i) => (
          <View key={section.id} id={`section-${section.id}`}>
            <Heading id={`section-${section.id}`} title={`${i + 1}. ${t(`sections.${section.id}`)}`} onPage={onPage} />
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
            style={[s.page, landscape ? { paddingHorizontal: 36, paddingTop: 30, paddingBottom: 48 } : {}]}
          >
            <Footer title={report.ideaTitle} landscape={landscape} />
            <View id={`section-${section.id}`} style={{ flex: 1 }} wrap={false}>
              <Heading id={`section-${section.id}`} title={`${strategyStart + i}. ${t(`sections.${section.id}`)}`} onPage={onPage} />
              <Text style={s.note}>{section.note}</Text>
              {section.id === "canvas" ? <CanvasPdf canvas={content.canvas!} tr={tr} /> : <SwotPdf swot={content.swot!} tr={tr} />}
            </View>
          </Page>
        );
      })}

      <Page size="A4" style={s.page} wrap>
        {footer}
        {extras.map((extra, i) => (
          <View key={extra.id} id={`section-${extra.id}`}>
            <Heading id={`section-${extra.id}`} title={`${extrasStart + i}. ${t(`sections.${extra.id}`)}`} onPage={onPage} />
            {extra.render(tr)}
          </View>
        ))}

        <View id="bibliography">
          <Heading id="bibliography" title={`${bibliographyNumber}. ${t("bibliography")}`} onPage={onPage} />
          <Text style={s.note} minPresenceAhead={40}>{t("flaggedNote", { count: content.source_check.flagged })}</Text>
          {content.sources.map((source) => (
            <View key={source.id} id={`src-${source.id}`} style={s.source} wrap={false}>
              <Text style={s.sourceId}>{`[${source.id}]`}</Text>
              <View style={{ flex: 1 }}>
                <Text>
                  <Text style={{ fontWeight: 700 }}>{hostOf(source.url)}</Text>
                  {/* Kaynak sınıfı (kod belirler, adresten: docs/scoring.md) */}
                  <Text style={{ color: MUTED, fontSize: 7.5 }}>{`  ·  ${tr.tier(sourceTier(source.url, content.region?.code))}`}</Text>
                  <Text style={{ color: FAINT, fontSize: 7.5 }}>
                    {`  ·  ${t("accessed", { date: format.dateTime(new Date(source.accessed_at), { dateStyle: "medium" }) })}`}
                  </Text>
                </Text>
                <Link src={source.url} style={s.link}>
                  {pdfText(source.title) || hostOf(source.url)}
                </Link>
                <Text style={s.host}>{shortUrl(source.url)}</Text>
              </View>
            </View>
          ))}
        </View>
      </Page>
    </Document>
  );
}

const MAX_PASSES = 3;

/**
 * Raporun PDF'ini üretir (etiketler raporun dilinde). İçindekilerdeki sayfa
 * numaraları oturana kadar yeniden çizer (normalde iki geçiş).
 */
export async function renderReportPdf(original: FullReportRecord): Promise<Buffer> {
  await preparePdfFonts();
  // Rakam makullük kontrolünün işaretleri (eski raporda içerik aynen kalır)
  const { content } = annotateFullReport(original.content);
  const report = content === original.content ? original : { ...original, content };
  let pages: SectionPages = {};
  let buffer: Buffer | null = null;
  for (let pass = 0; pass < MAX_PASSES; pass++) {
    const measured: SectionPages = {};
    buffer = await renderToBuffer(
      <ReportDocument
        report={report}
        locale={report.content.language}
        pages={pages}
        onPage={(id, page) => {
          measured[id] = page;
        }}
      />,
    );
    const settled = samePages(pages, measured);
    pages = measured;
    if (settled) break;
  }
  return buffer!;
}
