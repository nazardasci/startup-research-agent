"use client";

import { useId, useRef, useState, type KeyboardEvent } from "react";
import { useFormatter, useTranslations } from "next-intl";
import type { IdeaDefinition } from "@sra/shared";
import type { DecisionChoice } from "@/lib/ideas/decision";
import { DEFINITION_FIELDS } from "@/lib/ideas/versions";
import { isTerminal, type JobStatus } from "@/lib/jobs/progress";
import type { ScoreBand } from "@/lib/score";
import { cn } from "@/lib/utils";

// Fikrin sürümleri (v1, v2, v3) sekme olarak: tanım, puan, bant ve karar.
// Puan ve bandı kod hesapladı (reports.score); burada sadece gösterilir.

export type VersionView = {
  id: string;
  versionNo: number;
  createdAt: string;
  definition: IdeaDefinition | null;
  score: number | null;
  band: ScoreBand | null;
  decision: { choice: DecisionChoice; note: string | null } | null;
  jobStatus: JobStatus | null;
};

const BAND_TEXT: Record<ScoreBand, string> = {
  good: "text-score-good",
  medium: "text-score-medium",
  weak: "text-score-weak",
};

export default function VersionHistory({ versions }: { versions: VersionView[] }) {
  const t = useTranslations("IdeaDetailPage.versions");
  const bands = useTranslations("Score.bands");
  const fields = useTranslations("IdeaFlow.fields");
  const stages = useTranslations("IdeaFlow.stages");
  const format = useFormatter();
  const ids = useId();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const tabs = useRef<(HTMLButtonElement | null)[]>([]);
  // Yeni sürüm gelince, kullanıcı seçim yapmadıysa son sürüm açık kalır
  const index = Math.max(0, versions.findIndex((v) => v.id === selectedId));
  const active = selectedId && versions.some((v) => v.id === selectedId) ? versions[index] : versions.at(-1);
  if (!active) return null;

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>, current: number) {
    const move = { ArrowRight: 1, ArrowLeft: -1 }[event.key];
    if (!move) return;
    event.preventDefault();
    const next = (current + move + versions.length) % versions.length;
    setSelectedId(versions[next].id);
    tabs.current[next]?.focus();
  }

  const status = (version: VersionView) => {
    if (version.score != null) return null;
    return version.jobStatus && !isTerminal(version.jobStatus) ? t("scanning") : t("noReport");
  };
  const number = (value: number) => format.number(value, { maximumFractionDigits: 1 });
  const valueOf = (definition: IdeaDefinition, field: (typeof DEFINITION_FIELDS)[number]) => {
    const value = definition[field];
    if (!value) return t("empty");
    return field === "stage" ? stages(definition.stage) : value;
  };

  return (
    <section aria-labelledby={`${ids}-title`} className="flex flex-col gap-4 border-t border-border py-6">
      <h2 id={`${ids}-title`} className="text-lg font-semibold text-foreground">
        {t("title")}
      </h2>
      <div role="tablist" aria-label={t("tabs")} className="flex flex-wrap gap-2">
        {versions.map((version, i) => {
          const selected = version.id === active.id;
          return (
            <button
              key={version.id}
              ref={(element) => {
                tabs.current[i] = element;
              }}
              type="button"
              role="tab"
              id={`${ids}-tab-${version.id}`}
              aria-selected={selected}
              aria-controls={`${ids}-panel`}
              tabIndex={selected ? 0 : -1}
              onClick={() => setSelectedId(version.id)}
              onKeyDown={(event) => onKeyDown(event as unknown as KeyboardEvent<HTMLDivElement>, i)}
              className={cn(
                "flex min-h-11 items-center gap-2 rounded-lg px-3 py-1.5 text-sm transition-colors focus-visible:outline-2 focus-visible:outline-ring",
                selected ? "bg-surface-2 text-foreground ring-1 ring-brand" : "text-muted-foreground hover:bg-surface-2",
              )}
            >
              <span className="font-medium">{t("tab", { number: version.versionNo })}</span>
              {version.score != null && version.band && (
                <span className={cn("font-mono tabular-nums", BAND_TEXT[version.band])}>{number(version.score)}</span>
              )}
            </button>
          );
        })}
      </div>

      <div
        role="tabpanel"
        id={`${ids}-panel`}
        aria-labelledby={`${ids}-tab-${active.id}`}
        tabIndex={0}
        className="flex flex-col gap-4 rounded-xl bg-card p-4 ring-1 ring-foreground/10 focus-visible:outline-2 focus-visible:outline-ring"
      >
        <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4">
          <div>
            <dt className="text-xs text-muted-foreground">{t("score")}</dt>
            <dd className="font-mono text-foreground tabular-nums">
              {active.score != null ? number(active.score) : (status(active) ?? t("noScore"))}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t("band")}</dt>
            <dd className={cn("font-medium", active.band ? BAND_TEXT[active.band] : "text-muted-foreground")}>
              {active.band ? bands(active.band) : t("noBand")}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t("decision")}</dt>
            <dd className="text-foreground">{active.decision ? t(`choice.${active.decision.choice}`) : t("noDecision")}</dd>
          </div>
          <div>
            <dt className="text-xs text-muted-foreground">{t("date")}</dt>
            <dd className="text-sm text-foreground">
              {format.dateTime(new Date(active.createdAt), { dateStyle: "medium", timeStyle: "short" })}
            </dd>
          </div>
        </dl>

        {active.decision?.note && (
          <div className="flex max-w-[72ch] flex-col gap-1 border-t border-border pt-3">
            <h3 className="text-xs text-muted-foreground">{t("change")}</h3>
            <p className="text-sm text-foreground">{active.decision.note}</p>
          </div>
        )}

        {active.definition ? (
          <details className="border-t border-border pt-3">
            <summary className="cursor-pointer text-sm font-medium text-foreground">{t("definition")}</summary>
            <dl className="mt-3 grid gap-3 sm:grid-cols-2">
              {DEFINITION_FIELDS.map((field) => (
                <div key={field} className="min-w-0">
                  <dt className="text-xs text-muted-foreground">{fields(field)}</dt>
                  <dd className="text-sm text-foreground">{valueOf(active.definition!, field)}</dd>
                </div>
              ))}
            </dl>
          </details>
        ) : (
          <p className="text-sm text-muted-foreground">{t("noDefinition")}</p>
        )}
      </div>
    </section>
  );
}
