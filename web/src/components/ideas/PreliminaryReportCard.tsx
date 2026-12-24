import type { ReactNode } from "react";
import { useFormatter, useTranslations } from "next-intl";
import { ExternalLinkIcon, FlagIcon } from "lucide-react";
import CriterionBar from "@/components/CriterionBar";
import SourceTierBadge from "@/components/reports/SourceTierBadge";
import RegionLine from "@/components/reports/RegionLine";
import type { MarketRegion } from "@sra/shared";
import ScoreRing from "@/components/ScoreRing";
import { PlausibilityMark, PlausibilitySummary } from "@/components/reports/Plausibility";
import { linksForIds, type ReportSnapshot, type SourceLink } from "@/lib/jobs/progress";
import { marksByLocation } from "@/lib/reports/plausibility";
import { reportWeights } from "@/lib/score";

// Ön rapor kartı: puan halkası (bant yazıyla), özet, kriter dökümü, bayraklar,
// ilk rakipler, öneri ve gerekçe. Toplam puanı kod hesapladı (reports.score);
// kriter puanlarını ana ajan önerdi, her biri kaynaklı. Metinler ajan
// çıktılarından; yeni sayı yok (kod denetledi).
// Rakam makullük kontrolü (yeni raporlarda): başta "N rakam kontrol edilmeli",
// şüpheli rakamın metninin yanında uyarı işareti. Eski raporlarda yok.
// children: karar alanı (butonlar ya da verilen karar).

export default function PreliminaryReportCard({ report, children }: { report: ReportSnapshot; children?: ReactNode }) {
  const t = useTranslations("IdeaDetailPage.report");
  const format = useFormatter();
  const { content } = report;
  const percent = (weight: number) => format.number(weight, { style: "percent", maximumFractionDigits: 0 });
  // Ağırlıklar rapordaki kayıttan (eski raporda sürüm 1), sabitten değil
  const weights = reportWeights(content);
  const marks = marksByLocation(content.plausibility);
  const mark = (location: string) => <PlausibilityMark claims={marks.get(location) ?? []} />;

  return (
    <section aria-labelledby="report-title" className="flex flex-col gap-6 rounded-xl bg-card p-4 ring-1 ring-foreground/10 sm:p-6">
      <h2 id="report-title" className="font-heading text-xl font-semibold text-foreground">
        {t("title")}
      </h2>
      <RegionLine region={content.region} notes={content.region_notes} />
      <PlausibilitySummary plausibility={content.plausibility} />
      <div className="grid gap-6 border-b border-border pb-6 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center sm:gap-8">
        <ScoreRing score={report.score} />
        <div className="flex max-w-[72ch] flex-col gap-1.5 sm:border-l sm:border-border sm:pl-8">
          <h3 className="text-sm text-muted-foreground">
            {t("recommendation")}:{" "}
            <span className="font-heading text-base font-semibold text-foreground">{t(`choice.${content.recommendation}`)}</span>
          </h3>
          <p className="leading-relaxed text-foreground">
            {content.recommendation_rationale}
            {mark("recommendation_rationale")}
          </p>
        </div>
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-medium text-muted-foreground">{t("summary")}</h3>
        <p className="max-w-[72ch] text-foreground">
          {content.summary}
          {mark("summary")}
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
      </div>

      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-medium text-muted-foreground">{t("flags")}</h3>
        {content.flags.length ? (
          <ul className="flex flex-wrap gap-2">
            {content.flags.map((flag) => (
              <li
                key={flag}
                className="inline-flex items-center gap-1.5 rounded-md bg-surface-2 px-2 py-1 text-sm text-foreground"
              >
                <FlagIcon className="size-3.5 text-muted-foreground" aria-hidden="true" />
                {t(`flag.${flag}`)}
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-sm text-muted-foreground">{t("noFlags")}</p>
        )}
      </div>

      {content.competitors.length > 0 && (
        <div className="flex flex-col gap-2">
          <h3 className="text-sm font-medium text-muted-foreground">{t("competitors")}</h3>
          <ul className="flex flex-wrap gap-2">
            {content.competitors.map((c) => (
              <li key={c.name}>
                <ExternalLink link={{ url: c.url, title: c.name, host: c.name }} region={content.region?.code} />
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="flex flex-col gap-3">
        <h3 className="text-sm font-medium text-muted-foreground">{t("criteria")}</h3>
        <ul className="divide-y divide-border border-y border-border">
          {content.scores.map((score) => {
            const links = linksForIds(content.sources, score.source_ids);
            return (
              <li key={score.criterion} className="flex flex-col gap-2 py-3">
                <div className="grid items-center gap-x-4 gap-y-1.5 sm:grid-cols-[11rem_minmax(0,1fr)_auto]">
                  <span className="font-medium text-foreground">{t(`criterion.${score.criterion}`)}</span>
                  <CriterionBar value={score.value} label={t("criterionValue", { value: score.value, max: 5 })} />
                  <span className="text-sm text-muted-foreground tabular-nums sm:text-right">
                    {t("weight", { weight: percent(weights[score.criterion]) })}
                  </span>
                </div>
                <p className="max-w-[72ch] text-sm text-foreground">
                  {score.rationale}
                  {mark(`scores.${score.criterion}`)}
                </p>
                {links.length > 0 && (
                  <ul className="flex flex-wrap gap-1.5" aria-label={t("sources")}>
                    {links.map((link) => (
                      <li key={link.url}>
                        <ExternalLink link={link} small region={content.region?.code} />
                      </li>
                    ))}
                  </ul>
                )}
              </li>
            );
          })}
        </ul>
      </div>

      <p className="max-w-[72ch] text-sm text-muted-foreground">{t("scoreNote")}</p>

      {children}
    </section>
  );
}

function ExternalLink({ link, small = false, region }: { link: SourceLink; small?: boolean; region?: MarketRegion }) {
  const t = useTranslations("IdeaDetailPage.report");
  return (
    <a
      href={link.url}
      target="_blank"
      rel="noopener noreferrer"
      title={link.title}
      className={
        small
          ? "inline-flex max-w-56 items-center gap-1 rounded-sm bg-surface-2 px-1.5 py-0.5 text-xs text-brand hover:text-brand-hover focus-visible:outline-2 focus-visible:outline-ring"
          : "inline-flex max-w-64 items-center gap-1.5 rounded-md bg-surface-2 px-2 py-1 text-sm text-brand hover:text-brand-hover focus-visible:outline-2 focus-visible:outline-ring"
      }
    >
      <span className="truncate">{link.host}</span>
      <SourceTierBadge url={link.url} region={region} />
      <ExternalLinkIcon className="size-3 shrink-0" aria-hidden="true" />
      <span className="sr-only">{t("opensInNewTab")}</span>
    </a>
  );
}
