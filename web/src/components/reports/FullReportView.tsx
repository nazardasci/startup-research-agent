import type { ReactNode } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { ExternalLinkIcon, TriangleAlertIcon } from "lucide-react";
import { computeScore } from "@sra/agents/score";
import type {
  Contacts,
  FullReport,
  FullReportSection,
  LeanCanvas,
  LeanCanvasBoxId,
  ReportSentence,
  Roadmap,
  StrategyItem,
  Swot,
  SwotQuadrantId,
} from "@sra/shared";
import ScoreRing from "@/components/ScoreRing";
import CopyButton from "@/components/reports/CopyButton";
import { hostOf, type FullReportRecord } from "@/lib/reports/full";
import { cn } from "@/lib/utils";

// Detaylı rapor sayfası: solda içindekiler, sağda bölümler sırayla; rakip,
// patent ve hibe tabloları; puan dökümü (formülle); sonda kaynakça.
// [s3] etiketleri kaynakçadaki satıra gider. Kaynak kontrolünde işaretlenen
// cümleler gri, küçük ve uyarı simgesiyle gösterilir.
// Ek bölümler (yeni raporlarda): iş modeli kanvası, SWOT, uygulama planı /
// yol haritası ve kimlerle iletişime geçmeli. Eski raporlarda yoklar; sayfa
// onlarsız açılır.
// actions: başlıktaki butonlar (sahibin sayfasında geri, paylaş, PDF;
// paylaşım sayfasında sadece PDF). Bileşen sahibin bilgisini göstermez.
// Metinler ajan çıktılarından; toplam puanı kod hesapladı (reports.score).

const sectionAnchor = (id: string) => `section-${id}`;
const sourceAnchor = (id: string) => `src-${id}`;
const BIBLIOGRAPHY = "bibliography";

export default function FullReportView({ report, actions }: { report: FullReportRecord; actions: ReactNode }) {
  const t = useTranslations("ReportPage");
  const format = useFormatter();
  const { content } = report;
  const anchors = [
    ...content.sections.map((s) => ({ id: sectionAnchor(s.id), label: t(`sections.${s.id}`) })),
    ...(content.canvas ? [{ id: sectionAnchor("canvas"), label: t("sections.canvas") }] : []),
    ...(content.swot ? [{ id: sectionAnchor("swot"), label: t("sections.swot") }] : []),
    ...(content.roadmap ? [{ id: sectionAnchor("roadmap"), label: t("sections.roadmap") }] : []),
    ...(content.contacts ? [{ id: sectionAnchor("contacts"), label: t("sections.contacts") }] : []),
    { id: BIBLIOGRAPHY, label: t("bibliography") },
  ];

  return (
    <div data-wide className="flex flex-col gap-8 lg:grid lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-10">
      <nav aria-labelledby="toc-title" className="lg:sticky lg:top-6 lg:self-start">
        <p id="toc-title" className="mb-2 text-sm font-medium text-muted-foreground">
          {t("toc")}
        </p>
        <ol className="flex flex-col gap-1 border-l border-border text-sm">
          {anchors.map((a) => (
            <li key={a.id}>
              <a
                href={`#${a.id}`}
                className="-ml-px block border-l border-transparent py-1 pl-3 text-muted-foreground hover:border-brand hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
              >
                {a.label}
              </a>
            </li>
          ))}
        </ol>
      </nav>

      <article className="flex min-w-0 flex-col gap-10">
        <header className="flex flex-col gap-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-6">
            <ScoreRing score={report.score} />
            <div className="flex flex-wrap items-start gap-2">{actions}</div>
          </div>
          <p className="text-sm text-muted-foreground">
            {t("flaggedNote", { count: content.source_check.flagged })}
          </p>
          {content.missing_agents.length > 0 && (
            <p className="text-sm text-muted-foreground">
              {t("missingAgents", {
                agents: format.list(
                  content.missing_agents.map((a) => t(`agents.${a}`)),
                  { type: "conjunction" },
                ),
              })}
            </p>
          )}
        </header>

        {content.sections.map((section) => (
          <Section key={section.id} id={sectionAnchor(section.id)} title={t(`sections.${section.id}`)}>
            <Paragraphs section={section} />
            {section.id === "competitors" && <CompetitorTable report={content} />}
            {section.id === "patents" && <PatentTable report={content} />}
            {section.id === "grants" && <GrantTable report={content} />}
            {section.id === "score" && <ScoreBreakdown report={content} />}
          </Section>
        ))}

        {content.canvas && (
          <Section id={sectionAnchor("canvas")} title={t("sections.canvas")}>
            <CanvasView canvas={content.canvas} />
          </Section>
        )}
        {content.swot && (
          <Section id={sectionAnchor("swot")} title={t("sections.swot")}>
            <SwotView swot={content.swot} />
          </Section>
        )}
        {content.roadmap && (
          <Section id={sectionAnchor("roadmap")} title={t("sections.roadmap")}>
            <RoadmapView roadmap={content.roadmap} report={content} />
          </Section>
        )}
        {content.contacts && (
          <Section id={sectionAnchor("contacts")} title={t("sections.contacts")}>
            <ContactsView contacts={content.contacts} />
          </Section>
        )}

        <Section id={BIBLIOGRAPHY} title={t("bibliography")}>
          <ol className="flex flex-col gap-3 text-sm">
            {content.sources.map((source) => (
              <li key={source.id} id={sourceAnchor(source.id)} className="flex scroll-mt-6 gap-3 target:rounded-sm target:ring-1 target:ring-brand">
                <span className="w-9 shrink-0 font-mono text-muted-foreground">[{source.id}]</span>
                <span className="min-w-0">
                  <a
                    href={source.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="break-words text-brand hover:text-brand-hover focus-visible:outline-2 focus-visible:outline-ring"
                  >
                    {source.title}
                    <ExternalLinkIcon className="ml-1 inline size-3" aria-hidden="true" />
                    <span className="sr-only">{t("opensInNewTab")}</span>
                  </a>
                  <span className="block text-muted-foreground">
                    {hostOf(source.url)} ·{" "}
                    {t("accessed", { date: format.dateTime(new Date(source.accessed_at), { dateStyle: "medium" }) })}
                  </span>
                </span>
              </li>
            ))}
          </ol>
        </Section>
      </article>
    </div>
  );
}

function Section({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id}-title`} className="flex scroll-mt-6 flex-col gap-4">
      <h2 id={`${id}-title`} className="border-b border-border pb-2 font-heading text-xl font-semibold text-foreground">
        {title}
      </h2>
      {children}
    </section>
  );
}

function Paragraphs({ section }: { section: FullReportSection }) {
  const t = useTranslations("ReportPage");
  if (!section.paragraphs.length) {
    return section.id === "score" ? null : <p className="text-sm text-muted-foreground">{t("noText")}</p>;
  }
  return (
    <div className="flex max-w-prose flex-col gap-3 text-foreground">
      {section.paragraphs.map((paragraph, i) => (
        <p key={i} className="leading-relaxed">
          {paragraph.map((sentence, j) => (
            <Sentence key={j} sentence={sentence} />
          ))}
        </p>
      ))}
    </div>
  );
}

function Sentence({ sentence }: { sentence: ReportSentence }) {
  const t = useTranslations("ReportPage");
  const note = sentence.flag ? t(`flag.${sentence.flag}`) : null;
  return (
    <>
      <span className={note ? "text-sm text-muted-foreground" : undefined} title={note ?? undefined}>
        {note && (
          <>
            <TriangleAlertIcon className="mr-1 inline size-3.5 align-[-2px]" aria-hidden="true" />
            <span className="sr-only">{note} </span>
          </>
        )}
        {sentence.text}
      </span>
      <Citations ids={sentence.source_ids} />{" "}
    </>
  );
}

function Citations({ ids }: { ids: string[] }) {
  const t = useTranslations("ReportPage");
  if (!ids.length) return null;
  return (
    <>
      {ids.map((id) => (
        <a
          key={id}
          href={`#${sourceAnchor(id)}`}
          aria-label={t("sourceRef", { id })}
          className="ml-0.5 align-super font-mono text-[0.7rem] text-brand hover:text-brand-hover focus-visible:outline-2 focus-visible:outline-ring"
        >
          [{id}]
        </a>
      ))}
    </>
  );
}

// ---------- Tablolar ----------

function Table({ head, children, caption }: { head: string[]; children: ReactNode; caption: string }) {
  return (
    <div className="overflow-x-auto rounded-lg ring-1 ring-border">
      <table className="w-full min-w-xl text-left text-sm">
        <caption className="sr-only">{caption}</caption>
        <thead className="bg-surface-2 text-xs text-muted-foreground">
          <tr>
            {head.map((h) => (
              <th key={h} scope="col" className="px-3 py-2 font-medium">
                {h}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-border align-top text-foreground">{children}</tbody>
      </table>
    </div>
  );
}

const cellClass = "px-3 py-2";

function Missing({ children }: { children: ReactNode }) {
  return <span className="text-muted-foreground">{children}</span>;
}

function NameLink({ url, children }: { url: string | null; children: ReactNode }) {
  const t = useTranslations("ReportPage");
  if (!url) return <span className="font-medium">{children}</span>;
  return (
    <a
      href={url}
      target="_blank"
      rel="noopener noreferrer"
      className="font-medium text-brand hover:text-brand-hover focus-visible:outline-2 focus-visible:outline-ring"
    >
      {children}
      <ExternalLinkIcon className="ml-1 inline size-3" aria-hidden="true" />
      <span className="sr-only">{t("opensInNewTab")}</span>
    </a>
  );
}

function CompetitorTable({ report }: { report: FullReport }) {
  const t = useTranslations("ReportPage");
  if (!report.competitors.length) return <p className="text-sm text-muted-foreground">{t("noCompetitors")}</p>;
  return (
    <Table
      caption={t("sections.competitors")}
      head={[t("table.name"), t("table.product"), t("table.price"), t("table.pricingModel"), t("table.difference")]}
    >
      {report.competitors.map((c) => (
        <tr key={c.name}>
          <td className={cellClass}>
            <NameLink url={c.url}>{c.name}</NameLink>
            <Citations ids={[c.source_id]} />
          </td>
          <td className={cellClass}>{c.product ?? <Missing>{t("notStated")}</Missing>}</td>
          <td className={cellClass}>{c.price ?? <Missing>{t("notFound")}</Missing>}</td>
          <td className={cellClass}>{c.pricing_model ?? <Missing>{t("notFound")}</Missing>}</td>
          <td className={cellClass}>{c.difference ?? <Missing>{t("notStated")}</Missing>}</td>
        </tr>
      ))}
    </Table>
  );
}

function PatentTable({ report }: { report: FullReport }) {
  const t = useTranslations("ReportPage");
  if (!report.patents.length) return <p className="text-sm text-muted-foreground">{t("noPatents")}</p>;
  return (
    <Table
      caption={t("sections.patents")}
      head={[t("table.title"), t("table.patentNumber"), t("table.owner"), t("table.relevance")]}
    >
      {report.patents.map((p) => (
        <tr key={p.title}>
          <td className={cellClass}>
            <NameLink url={p.url}>{p.title}</NameLink>
            <Citations ids={[p.source_id]} />
          </td>
          <td className={cn(cellClass, "font-mono text-xs")}>{p.patent_number ?? <Missing>{t("notStated")}</Missing>}</td>
          <td className={cellClass}>{p.owner ?? <Missing>{t("notStated")}</Missing>}</td>
          <td className={cellClass}>{p.relevance ?? <Missing>{t("notStated")}</Missing>}</td>
        </tr>
      ))}
    </Table>
  );
}

function GrantTable({ report }: { report: FullReport }) {
  const t = useTranslations("ReportPage");
  if (!report.grants.length) return <p className="text-sm text-muted-foreground">{t("noGrants")}</p>;
  return (
    <Table caption={t("sections.grants")} head={[t("table.program"), t("table.amount"), t("table.deadline")]}>
      {report.grants.map((g) => (
        <tr key={g.program}>
          <td className={cellClass}>
            <NameLink url={g.url}>{g.program}</NameLink>
            <Citations ids={[g.source_id]} />
          </td>
          <td className={cellClass}>{g.amount ?? <Missing>{t("notStated")}</Missing>}</td>
          <td className={cellClass}>
            <span className="flex flex-wrap items-center gap-2">
              {g.deadline ?? <Missing>{t("notStated")}</Missing>}
              {!g.deadline_verified && (
                <span className="inline-flex items-center gap-1 rounded-sm bg-surface-2 px-1.5 py-0.5 text-xs text-muted-foreground">
                  <TriangleAlertIcon className="size-3" aria-hidden="true" />
                  {t("verifyDate")}
                </span>
              )}
            </span>
          </td>
        </tr>
      ))}
    </Table>
  );
}

function ScoreBreakdown({ report }: { report: FullReport }) {
  const t = useTranslations("ReportPage");
  const format = useFormatter();
  const { score, items } = computeScore(report.scores);
  const percent = (w: number) => format.number(w, { style: "percent", maximumFractionDigits: 0 });
  return (
    <div className="flex flex-col gap-3">
      <Table
        caption={t("sections.score")}
        head={[t("table.criterion"), t("table.value"), t("table.weight"), t("table.points"), t("table.rationale")]}
      >
        {items.map((item) => {
          const entry = report.scores.find((s) => s.criterion === item.criterion)!;
          return (
            <tr key={item.criterion}>
              <td className={cn(cellClass, "font-medium")}>{t(`criterion.${item.criterion}`)}</td>
              <td className={cn(cellClass, "font-mono tabular-nums")}>{t("criterionValue", { value: item.value })}</td>
              <td className={cn(cellClass, "font-mono tabular-nums")}>{percent(item.weight)}</td>
              <td className={cn(cellClass, "font-mono tabular-nums")}>
                {format.number(item.points, { maximumFractionDigits: 1 })}
              </td>
              <td className={cellClass}>
                {entry.rationale}
                <Citations ids={entry.source_ids} />
              </td>
            </tr>
          );
        })}
        <tr className="bg-surface-2">
          <td className={cn(cellClass, "font-medium")} colSpan={3}>
            {t("total")}
          </td>
          <td className={cn(cellClass, "font-mono font-semibold tabular-nums")}>{score}</td>
          <td className={cellClass} />
        </tr>
      </Table>
      <p className="font-mono text-sm text-foreground">{t("formula")}</p>
      <p className="max-w-prose text-sm text-muted-foreground">{t("formulaNote")}</p>
    </div>
  );
}

// ---------- Uygulama planı ve iletişim ----------

function Block({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <h4 className="text-sm font-medium text-muted-foreground">{title}</h4>
      {note && <p className="text-xs text-muted-foreground">{note}</p>}
      {children}
    </div>
  );
}

function SentenceList({ items, ordered = false }: { items: ReportSentence[]; ordered?: boolean }) {
  const List = ordered ? "ol" : "ul";
  return (
    <List
      className={cn(
        "flex flex-col gap-1 pl-5 text-sm leading-relaxed text-foreground",
        ordered ? "list-decimal" : "list-disc",
      )}
    >
      {items.map((item, i) => (
        <li key={i}>
          <Sentence sentence={item} />
        </li>
      ))}
    </List>
  );
}

function RoadmapView({ roadmap, report }: { roadmap: Roadmap; report: FullReport }) {
  const t = useTranslations("ReportPage");
  const grants = new Map(report.grants.map((g) => [g.program, g]));
  return (
    <div className="flex flex-col gap-6">
      <ol className="flex flex-col gap-4 border-l-2 border-border pl-5 sm:pl-6">
        {roadmap.phases.map((phase, i) => (
          <li key={phase.id} className="relative">
            <span
              aria-hidden="true"
              className="absolute top-5 -left-[2.05rem] flex size-6 items-center justify-center rounded-full bg-brand text-xs font-semibold text-background sm:-left-[2.3rem]"
            >
              {i + 1}
            </span>
            <article className="flex flex-col gap-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10 sm:p-5">
              <header>
                <p className="text-xs font-medium tracking-wide text-brand uppercase">{t(`plan.period.${phase.id}`)}</p>
                <h3 className="font-heading text-lg font-semibold text-foreground">{t(`plan.phase.${phase.id}`)}</h3>
                {phase.goal.length > 0 && (
                  <p className="mt-1 leading-relaxed text-foreground">
                    <span className="sr-only">{t("plan.goal")}: </span>
                    {phase.goal.map((s, j) => (
                      <Sentence key={j} sentence={s} />
                    ))}
                  </p>
                )}
              </header>
              <div className="grid gap-4 sm:grid-cols-2">
                {phase.tasks.length > 0 && (
                  <Block title={t("plan.tasks")}>
                    <SentenceList items={phase.tasks} />
                  </Block>
                )}
                <div className="flex flex-col gap-4">
                  {phase.success_metrics.length > 0 && (
                    <Block title={t("plan.metrics")} note={t("plan.metricsNote")}>
                      <SentenceList items={phase.success_metrics} />
                    </Block>
                  )}
                  {phase.team.length > 0 && (
                    <Block title={t("plan.team")}>
                      <p className="text-sm text-foreground">{phase.team.join(" · ")}</p>
                    </Block>
                  )}
                </div>
                {phase.risks.length > 0 && (
                  <Block title={t("plan.risks")}>
                    <SentenceList items={phase.risks} />
                  </Block>
                )}
                <Block title={t("plan.budget")}>
                  {phase.budget.length > 0 ? (
                    <SentenceList items={phase.budget} />
                  ) : (
                    <p className="text-sm text-muted-foreground">{t("plan.noBudget")}</p>
                  )}
                </Block>
              </div>
              {phase.grants.length > 0 && (
                <Block title={t("plan.grants")}>
                  <ul className="flex flex-col gap-1.5 text-sm">
                    {phase.grants.map((name) => {
                      const grant = grants.get(name);
                      return (
                        <li key={name} className="flex flex-wrap items-center gap-x-2 gap-y-1">
                          <span>
                            <NameLink url={grant?.url ?? null}>{name}</NameLink>
                            {grant && <Citations ids={[grant.source_id]} />}
                          </span>
                          <span className="text-muted-foreground">
                            {grant?.deadline ? t("plan.deadline", { date: grant.deadline }) : t("plan.noDeadline")}
                          </span>
                          {grant?.deadline && !grant.deadline_verified && (
                            <span className="inline-flex items-center gap-1 rounded-sm bg-surface-2 px-1.5 py-0.5 text-xs text-muted-foreground">
                              <TriangleAlertIcon className="size-3" aria-hidden="true" />
                              {t("verifyDate")}
                            </span>
                          )}
                        </li>
                      );
                    })}
                  </ul>
                </Block>
              )}
            </article>
          </li>
        ))}
      </ol>
      <div className="grid gap-4 sm:grid-cols-2">
        {roadmap.mvp_features.length > 0 && (
          <Block title={t("plan.mvpFeatures")}>
            <SentenceList items={roadmap.mvp_features} ordered />
          </Block>
        )}
        {roadmap.deferred.length > 0 && (
          <Block title={t("plan.deferred")}>
            <SentenceList items={roadmap.deferred} />
          </Block>
        )}
      </div>
    </div>
  );
}

/** LinkedIn rozeti (lucide'da marka ikonu yok) */
function LinkedInBadge() {
  return (
    <span
      aria-hidden="true"
      className="inline-flex size-5 items-center justify-center rounded-[4px] bg-[#0a66c2] text-[0.7rem] leading-none font-bold text-white"
    >
      in
    </span>
  );
}

function ContactsView({ contacts }: { contacts: Contacts }) {
  const t = useTranslations("ReportPage");
  return (
    <div className="flex flex-col gap-8">
      <div className="flex flex-col gap-3">
        <h3 className="font-heading text-base font-semibold text-foreground">{t("plan.institutions")}</h3>
        <p className="max-w-prose text-sm text-muted-foreground">{t("plan.institutionsNote")}</p>
        {contacts.institutions.length ? (
          <Table
            caption={t("plan.institutions")}
            head={[t("plan.table.name"), t("plan.table.type"), t("plan.table.why"), t("plan.table.phase")]}
          >
            {contacts.institutions.map((inst) => (
              <tr key={inst.name}>
                <td className={cellClass}>
                  <NameLink url={inst.url}>{inst.name}</NameLink>
                  <span className="block text-xs text-muted-foreground">{hostOf(inst.url)}</span>
                </td>
                <td className={cellClass}>{t(`plan.institutionType.${inst.type}`)}</td>
                <td className={cellClass}>
                  {inst.why.map((s, i) => (
                    <Sentence key={i} sentence={s} />
                  ))}
                </td>
                <td className={cn(cellClass, "whitespace-nowrap")}>
                  {t(`plan.phase.${inst.phase}`)}
                  <span className="block text-xs text-muted-foreground">{t(`plan.period.${inst.phase}`)}</span>
                </td>
              </tr>
            ))}
          </Table>
        ) : (
          <p className="text-sm text-muted-foreground">{t("plan.noInstitutions")}</p>
        )}
      </div>

      {contacts.roles.length > 0 && (
        <div className="flex flex-col gap-3">
          <h3 className="font-heading text-base font-semibold text-foreground">{t("plan.roles")}</h3>
          <p className="max-w-prose text-sm text-muted-foreground">{t("plan.rolesNote")}</p>
          <ul className="divide-y divide-border border-y border-border">
            {contacts.roles.map((role) => (
              <li key={role.role} className="flex items-start justify-between gap-4 py-3">
                <span className="min-w-0">
                  <span className="font-medium text-foreground">{role.role}</span>
                  <span className="ml-2 rounded-sm bg-surface-2 px-1.5 py-0.5 text-xs whitespace-nowrap text-muted-foreground">
                    {t(`plan.phase.${role.phase}`)}
                  </span>
                  <span className="mt-0.5 block text-sm text-muted-foreground">{role.why}</span>
                </span>
                <a
                  href={role.linkedin_url}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={`${t("plan.linkedin", { role: role.search_keywords })} ${t("opensInNewTab")}`}
                  title={t("plan.linkedin", { role: role.search_keywords })}
                  className="inline-flex shrink-0 items-center gap-1 rounded-md p-1.5 text-muted-foreground hover:bg-accent/40 hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
                >
                  <LinkedInBadge />
                  <ExternalLinkIcon className="size-3" aria-hidden="true" />
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}

      {contacts.interview_questions.length > 0 && (
        <div className="flex flex-col gap-3">
          <h3 className="font-heading text-base font-semibold text-foreground">{t("plan.questions")}</h3>
          <ol className="flex max-w-prose list-decimal flex-col gap-1.5 pl-5 text-foreground">
            {contacts.interview_questions.map((q, i) => (
              <li key={i}>{q}</li>
            ))}
          </ol>
        </div>
      )}

      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="font-heading text-base font-semibold text-foreground">{t("plan.message")}</h3>
          <CopyButton text={contacts.first_message} />
        </div>
        <p className="text-sm text-muted-foreground">{t("plan.messageNote")}</p>
        <p className="max-w-prose rounded-lg bg-card p-4 leading-relaxed whitespace-pre-line text-foreground ring-1 ring-foreground/10">
          {contacts.first_message}
        </p>
      </div>
    </div>
  );
}

// ---------- İş modeli kanvası ve SWOT ----------

function StrategyList({ items }: { items: StrategyItem[] }) {
  const t = useTranslations("ReportPage");
  if (!items.length) return <p className="text-xs text-muted-foreground">{t("strategy.empty")}</p>;
  return (
    <ul className="flex flex-col gap-2 text-sm leading-snug text-foreground">
      {items.map((item, i) => (
        <li key={i} className={item.assumption ? "text-xs text-muted-foreground" : undefined}>
          {item.assumption && (
            <span
              title={t("strategy.assumptionHint")}
              className="mr-1.5 inline-block rounded-sm bg-surface-2 px-1 py-px align-[1px] text-[0.65rem] font-medium tracking-wide text-muted-foreground uppercase ring-1 ring-border"
            >
              {t("strategy.assumption")}
            </span>
          )}
          <Sentence sentence={item} />
        </li>
      ))}
    </ul>
  );
}

// Klasik Lean Canvas yerleşimi (xl ve üstü, 10 kolonlu ızgarada 5 sütun):
//   Problem | Çözüm / Temel metrikler | Değer önerisi | Haksız avantaj / Kanallar | Müşteri segmentleri
//   Maliyet yapısı                               | Gelir akışları
// Daha dar ekranlarda kutular numara sırasıyla alt alta (sm'de 2 kolon).
const CANVAS_LAYOUT: { id: LeanCanvasBoxId; n: number; place: string }[] = [
  { id: "problem", n: 1, place: "xl:col-span-2 xl:col-start-1 xl:row-span-2 xl:row-start-1" },
  { id: "customer_segments", n: 2, place: "xl:col-span-2 xl:col-start-9 xl:row-span-2 xl:row-start-1" },
  { id: "unique_value_proposition", n: 3, place: "xl:col-span-2 xl:col-start-5 xl:row-span-2 xl:row-start-1" },
  { id: "solution", n: 4, place: "xl:col-span-2 xl:col-start-3 xl:row-start-1" },
  { id: "channels", n: 5, place: "xl:col-span-2 xl:col-start-7 xl:row-start-2" },
  { id: "revenue_streams", n: 6, place: "xl:col-span-5 xl:col-start-6 xl:row-start-3" },
  { id: "cost_structure", n: 7, place: "xl:col-span-5 xl:col-start-1 xl:row-start-3" },
  { id: "key_metrics", n: 8, place: "xl:col-span-2 xl:col-start-3 xl:row-start-2" },
  { id: "unfair_advantage", n: 9, place: "xl:col-span-2 xl:col-start-7 xl:row-start-1" },
];

function CanvasView({ canvas }: { canvas: LeanCanvas }) {
  const t = useTranslations("ReportPage");
  return (
    <div className="flex flex-col gap-3">
      <p className="max-w-prose text-sm text-muted-foreground">{t("strategy.canvasNote")}</p>
      <div className="grid gap-px overflow-hidden rounded-xl bg-border ring-1 ring-border sm:grid-cols-2 xl:grid-cols-10">
        {CANVAS_LAYOUT.map(({ id, n, place }) => (
          <section
            key={id}
            aria-labelledby={`canvas-${id}`}
            className={cn("flex min-w-0 flex-col gap-2 bg-card p-3", place)}
          >
            <h3 id={`canvas-${id}`} className="flex items-baseline gap-1.5 text-sm font-semibold text-foreground">
              <span className="font-mono text-xs text-brand" aria-hidden="true">
                {n}
              </span>
              {t(`strategy.box.${id}`)}
            </h3>
            <StrategyList items={canvas[id]} />
          </section>
        ))}
      </div>
    </div>
  );
}

// Mevcut tema renkleri, düşük yoğunlukta zemin + sol kenar
const SWOT_STYLE: Record<SwotQuadrantId, { box: string; title: string }> = {
  strengths: { box: "border-score-good/60 bg-score-good/5", title: "text-score-good" },
  weaknesses: { box: "border-score-medium/60 bg-score-medium/5", title: "text-score-medium" },
  opportunities: { box: "border-brand/60 bg-brand/5", title: "text-brand" },
  threats: { box: "border-score-weak/60 bg-score-weak/5", title: "text-score-weak" },
};
const SWOT_ORDER: SwotQuadrantId[] = ["strengths", "weaknesses", "opportunities", "threats"];

function SwotView({ swot }: { swot: Swot }) {
  const t = useTranslations("ReportPage");
  return (
    <div className="flex flex-col gap-3">
      <p className="max-w-prose text-sm text-muted-foreground">{t("strategy.swotNote")}</p>
      <div className="grid gap-3 sm:grid-cols-2">
        {SWOT_ORDER.map((id) => (
          <section
            key={id}
            aria-labelledby={`swot-${id}`}
            className={cn("flex min-w-0 flex-col gap-2 rounded-xl border-l-4 p-4 ring-1 ring-border", SWOT_STYLE[id].box)}
          >
            <h3 id={`swot-${id}`} className="flex flex-wrap items-baseline gap-x-2 font-heading text-base font-semibold">
              <span className={SWOT_STYLE[id].title}>{t(`strategy.quadrant.${id}`)}</span>
              <span className="text-xs font-normal text-muted-foreground">
                {id === "strengths" || id === "weaknesses" ? t("strategy.internal") : t("strategy.external")}
              </span>
            </h3>
            <StrategyList items={swot[id]} />
          </section>
        ))}
      </div>
    </div>
  );
}
