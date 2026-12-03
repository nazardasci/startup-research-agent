"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import { FileTextIcon } from "lucide-react";
import { IdeaStageSchema } from "@sra/shared";
import { MAX_SUMMARY_FIELD_CHARS, type DocumentSummary, type DocumentSummaryField } from "@sra/agents/document-summary";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

// Belgeden çıkan özet, düzenlenebilir alanlarda. Belgede bulunamayan alanlar
// boş gelir ve işaretlenir (uydurulmaz). Onaylanınca özet IdeaFlow'a döner;
// oradan normal akış sürer: tanım adımı (sorular) -> tanım kartı -> tarama.

const LONG_FIELDS: DocumentSummaryField[] = ["problem", "target_customer", "solution", "revenue_model", "team"];

export default function DocumentSummaryCard({
  summary,
  fileName,
  truncated,
  pending,
  onConfirm,
  onStartOver,
}: {
  summary: DocumentSummary;
  fileName: string;
  truncated: boolean;
  pending: boolean;
  onConfirm: (summary: DocumentSummary) => void;
  onStartOver: () => void;
}) {
  const t = useTranslations("IdeaFlow");
  const td = useTranslations("IdeaDocument");
  const [empty, setEmpty] = useState(false);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "").trim() || null;
    const stage = IdeaStageSchema.safeParse(form.get("stage"));
    // Tanım adımı en az problemi ya da çözümü bilmeli; gerisini soru olarak sorar
    const isEmpty = !text("problem") && !text("solution");
    setEmpty(isEmpty);
    if (isEmpty) return;
    onConfirm({
      title: text("title"),
      problem: text("problem"),
      target_customer: text("target_customer"),
      solution: text("solution"),
      revenue_model: text("revenue_model"),
      team: text("team"),
      stage: stage.success ? stage.data : null,
    });
  }

  function label(field: DocumentSummaryField | "stage", id: string, missing: boolean) {
    return (
      <div className="flex flex-col gap-1">
        <label htmlFor={id} className="text-sm font-medium text-foreground">
          {td(`fields.${field}`)}
        </label>
        {missing && (
          <p id={`${id}-missing`} className="text-sm text-muted-foreground">
            {td("summary.notFound")}
          </p>
        )}
      </div>
    );
  }

  const missingClass = (missing: boolean) => cn(missing && "border-dashed border-muted-foreground/70");

  return (
    <form onSubmit={handleSubmit} className="rounded-xl border border-border bg-card">
      <div className="flex flex-col gap-2 border-b border-border px-5 py-4">
        <h2 className="text-lg font-semibold text-foreground">{td("summary.title")}</h2>
        <p className="text-sm text-muted-foreground">{td("summary.intro")}</p>
        <p className="flex min-w-0 items-center gap-2 text-sm text-muted-foreground">
          <FileTextIcon aria-hidden="true" className="size-4 shrink-0" />
          <span className="truncate" title={fileName}>
            {td("summary.source", { name: fileName })}
          </span>
        </p>
        {truncated && <p className="text-sm text-muted-foreground">{td("summary.truncated")}</p>}
      </div>

      <div className="grid gap-5 px-5 py-5 sm:grid-cols-2">
        <div className="flex flex-col gap-2 sm:col-span-2">
          {label("title", "doc-title", !summary.title)}
          <Input
            id="doc-title"
            name="title"
            defaultValue={summary.title ?? ""}
            maxLength={200}
            disabled={pending}
            aria-describedby={!summary.title ? "doc-title-missing" : undefined}
            className={missingClass(!summary.title)}
          />
        </div>

        {LONG_FIELDS.map((field) => {
          const id = `doc-${field}`;
          const missing = !summary[field];
          return (
            <div key={field} className="flex flex-col gap-2 sm:col-span-2">
              {label(field, id, missing)}
              <Textarea
                id={id}
                name={field}
                defaultValue={summary[field] ?? ""}
                rows={2}
                maxLength={MAX_SUMMARY_FIELD_CHARS}
                disabled={pending}
                aria-describedby={missing ? `${id}-missing` : undefined}
                className={cn("min-h-16 resize-y", missingClass(missing))}
              />
            </div>
          );
        })}

        <div className="flex flex-col gap-2">
          {label("stage", "doc-stage", !summary.stage)}
          <select
            id="doc-stage"
            name="stage"
            defaultValue={summary.stage ?? ""}
            disabled={pending}
            aria-describedby={!summary.stage ? "doc-stage-missing" : undefined}
            className={cn(
              "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50",
              missingClass(!summary.stage),
            )}
          >
            <option value="" className="bg-card">
              {td("summary.stageUnknown")}
            </option>
            {IdeaStageSchema.options.map((stage) => (
              <option key={stage} value={stage} className="bg-card">
                {t(`stages.${stage}`)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {empty && (
        <div className="px-5 pb-4">
          <Alert variant="destructive">
            <AlertDescription>{td("summary.empty")}</AlertDescription>
          </Alert>
        </div>
      )}

      <div className="flex flex-col-reverse gap-3 border-t border-border px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
        <Button type="button" variant="ghost" onClick={onStartOver} disabled={pending}>
          {t("startOver")}
        </Button>
        <Button type="submit" size="lg" className="h-10 px-5" disabled={pending} aria-disabled={pending}>
          {pending && <Spinner />}
          {pending ? td("summary.pending") : td("summary.submit")}
        </Button>
      </div>
    </form>
  );
}
