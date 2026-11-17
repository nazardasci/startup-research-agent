import type { ReactNode } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { ArrowLeftIcon, ExternalLinkIcon, TriangleAlertIcon } from "lucide-react";
import { computeScore } from "@sra/agents/score";
import type { FullReport, FullReportSection, ReportSentence } from "@sra/shared";
import ScoreRing from "@/components/ScoreRing";
import PdfDownloadButton from "@/components/reports/PdfDownloadButton";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { hostOf, type FullReportRecord } from "@/lib/reports/full";
import { cn } from "@/lib/utils";

// Detaylı rapor sayfası: solda içindekiler, sağda bölümler sırayla; rakip,
// patent ve hibe tabloları; puan dökümü (formülle); sonda kaynakça.
// [s3] etiketleri kaynakçadaki satıra gider. Kaynak kontrolünde işaretlenen
// cümleler gri, küçük ve uyarı simgesiyle gösterilir.
// Metinler ajan çıktılarından; toplam puanı kod hesapladı (reports.score).

const sectionAnchor = (id: string) => `section-${id}`;
const sourceAnchor = (id: string) => `src-${id}`;
const BIBLIOGRAPHY = "bibliography";

export default function FullReportView({ report }: { report: FullReportRecord }) {
  const t = useTranslations("ReportPage");
  const format = useFormatter();
  const { content } = report;
  const anchors = [
    ...content.sections.map((s) => ({ id: sectionAnchor(s.id), label: t(`sections.${s.id}`) })),
    { id: BIBLIOGRAPHY, label: t("bibliography") },
  ];

  return (
    <div className="flex flex-col gap-8 lg:grid lg:grid-cols-[13rem_minmax(0,1fr)] lg:gap-10">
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
            <div className="flex flex-wrap gap-2">
              <Link
                href={`/ideas/${report.ideaId}`}
                className={cn(buttonVariants({ variant: "outline", size: "lg" }), "bg-card")}
              >
                <ArrowLeftIcon aria-hidden="true" />
                {t("back")}
              </Link>
              <PdfDownloadButton reportId={report.id} />
            </div>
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
