import { useFormatter, useTranslations } from "next-intl";
import { ArrowDownIcon, ArrowRightIcon, ArrowUpIcon, FlagIcon, MinusIcon } from "lucide-react";
import type { IdeaDefinition, ReportFlag } from "@sra/shared";
import { compareReports, definitionChanges, type ComparableReport } from "@/lib/ideas/versions";
import type { ReportSnapshot } from "@/lib/jobs/progress";
import { cn } from "@/lib/utils";

// "v1 → v2" kartı. Sayılar iki raporun kod tarafından hesaplanan puanları ve
// farkları; değişim renkle birlikte ok ve yazıyla da gösterilir.

export type ComparisonBase = ComparableReport & {
  versionNo: number;
  definition: IdeaDefinition | null;
  nextDefinition: IdeaDefinition | null;
  /** Kullanıcının seçtiği pivot ya da yazdığı değişiklik (decisions.note) */
  change: string | null;
  /** Önceki raporda sonuç veremeyen ajanlar */
  missingAgents: string[];
};

function Delta({ value }: { value: number }) {
  const t = useTranslations("IdeaDetailPage.compare");
  const format = useFormatter();
  if (value === 0) {
    return (
      <span className="inline-flex items-center gap-1 text-sm text-muted-foreground">
        <MinusIcon className="size-3.5" aria-hidden="true" />
        {t("same")}
      </span>
    );
  }
  const up = value > 0;
  const Icon = up ? ArrowUpIcon : ArrowDownIcon;
  const label = format.number(value, { signDisplay: "always", maximumFractionDigits: 1 });
  return (
    <span className={cn("inline-flex items-center gap-1 text-sm font-medium", up ? "text-score-good" : "text-destructive")}>
      <Icon className="size-3.5" aria-hidden="true" />
      {t(up ? "up" : "down", { value: label })}
    </span>
  );
}

function FlagList({ title, flags }: { title: string; flags: ReportFlag[] }) {
  const report = useTranslations("IdeaDetailPage.report");
  return (
    <div className="flex flex-col gap-1.5">
      <h4 className="text-sm text-muted-foreground">{title}</h4>
      <ul className="flex flex-wrap gap-2">
        {flags.map((flag) => (
          <li key={flag} className="inline-flex items-center gap-1.5 rounded-md bg-surface-2 px-2 py-1 text-sm text-foreground">
            <FlagIcon className="size-3.5 text-muted-foreground" aria-hidden="true" />
            {report(`flag.${flag}`)}
          </li>
        ))}
      </ul>
    </div>
  );
}

export default function VersionComparison({
  base,
  report,
  versionNo,
}: {
  base: ComparisonBase;
  report: ReportSnapshot;
  versionNo: number;
}) {
  const t = useTranslations("IdeaDetailPage.compare");
  const labels = useTranslations("IdeaDetailPage.report");
  const fields = useTranslations("IdeaFlow.fields");
  const stages = useTranslations("IdeaFlow.stages");
  const format = useFormatter();
  const result = compareReports(base, report);
  const changes = base.definition && base.nextDefinition ? definitionChanges(base.definition, base.nextDefinition) : [];
  const uneven = base.missingAgents.length > 0 || report.content.missing_agents.length > 0;
  const number = (value: number) => format.number(value, { maximumFractionDigits: 1 });
  const fieldValue = (field: string, value: string | null) => {
    if (!value) return t("empty");
    return field === "stage" ? stages(value as "idea") : value;
  };

  return (
    <section aria-labelledby="version-compare" className="flex flex-col gap-5 rounded-xl bg-card p-4 ring-1 ring-foreground/10 sm:p-6">
      <div className="flex flex-col gap-3 border-b border-border pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div className="flex flex-col gap-1">
          <h2 id="version-compare" className="font-heading text-xl font-semibold text-foreground">
            {t("title", { from: base.versionNo, to: versionNo })}
          </h2>
          <p className="text-sm text-muted-foreground">{t("total")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <span className="inline-flex items-center gap-2 font-mono text-2xl font-semibold text-foreground tabular-nums">
            {number(result.from)}
            <ArrowRightIcon className="size-5 text-muted-foreground" aria-label="→" />
            {number(result.to)}
          </span>
          <Delta value={result.delta} />
        </div>
      </div>

      {uneven && <p className="max-w-[72ch] text-sm text-muted-foreground">{t("evidenceNote")}</p>}

      {base.change && (
        <div className="flex max-w-[72ch] flex-col gap-1">
          <h3 className="text-sm font-medium text-muted-foreground">{t("pivot")}</h3>
          <p className="text-foreground">{base.change}</p>
        </div>
      )}

      <div className="flex flex-col gap-2">
        <h3 className="text-sm font-medium text-muted-foreground">{t("criteria")}</h3>
        <ul className="divide-y divide-border border-y border-border">
          {result.criteria.map((row) => (
            <li key={row.criterion} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 gap-y-1 py-2 sm:grid-cols-[minmax(0,1fr)_6rem_8rem]">
              <span className="text-foreground">{labels(`criterion.${row.criterion}`)}</span>
              <span className="font-mono text-sm text-foreground tabular-nums sm:text-right">
                {row.from} → {row.to}
              </span>
              <span className="col-span-2 sm:col-span-1 sm:text-right">
                <Delta value={row.delta} />
              </span>
            </li>
          ))}
        </ul>
      </div>

      <div className="flex flex-col gap-3">
        {result.flagsAdded.length > 0 && <FlagList title={t("flagsAdded")} flags={result.flagsAdded} />}
        {result.flagsRemoved.length > 0 && <FlagList title={t("flagsRemoved")} flags={result.flagsRemoved} />}
        {result.flagsAdded.length === 0 && result.flagsRemoved.length === 0 && (
          <p className="text-sm text-muted-foreground">{t("noFlagChange")}</p>
        )}
      </div>

      <details className="group">
        <summary className="cursor-pointer text-sm font-medium text-foreground">
          {t("changes")} ({changes.length})
        </summary>
        {changes.length ? (
          <dl className="mt-3 flex flex-col divide-y divide-border">
            {changes.map((change) => (
              <div key={change.field} className="flex flex-col gap-2 py-3">
                <dt className="text-sm font-medium text-foreground">{fields(change.field)}</dt>
                <dd className="grid gap-3 text-sm sm:grid-cols-2">
                  <p className="text-muted-foreground">
                    <span className="block text-xs">{t("before")}</span>
                    {fieldValue(change.field, change.from)}
                  </p>
                  <p className="text-foreground">
                    <span className="block text-xs text-muted-foreground">{t("after")}</span>
                    {fieldValue(change.field, change.to)}
                  </p>
                </dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">{t("noChanges")}</p>
        )}
      </details>
    </section>
  );
}
