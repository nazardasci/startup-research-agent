"use client";

import { useTranslations } from "next-intl";
import { IdeaDefinitionSchema, IdeaStageSchema, type IdeaDefinition } from "@sra/shared";
import type { AskableField } from "@sra/agents";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

// Düzenlenebilir tanım kartı. Ajanlar bu tanımla araştırır; kullanıcı her
// alanı düzeltebilir. Metinde olmayan alanlar işaretlenir (uydurulmadı,
// "Belirtilmedi" yazıyor).

type TextField = Exclude<keyof IdeaDefinition, "stage" | "keywords_tr" | "keywords_en" | "assumptions">;

const LONG_FIELDS: TextField[] = ["problem", "target_customer", "solution", "value_proposition", "revenue_model"];
const SHORT_FIELDS: TextField[] = ["title", "sector", "geography", "technology", "team_resources"];
const OPTIONAL_FIELDS = new Set<keyof IdeaDefinition>(["technology", "team_resources", "assumptions"]);

const splitList = (value: string, separator: RegExp) =>
  value
    .split(separator)
    .map((s) => s.trim())
    .filter(Boolean);

export default function DefinitionCard({
  definition,
  missing,
  pending,
  onConfirm,
  onInvalid,
  onStartOver,
}: {
  definition: IdeaDefinition;
  missing: AskableField[];
  pending: boolean;
  onConfirm: (definition: IdeaDefinition) => void;
  onInvalid: () => void;
  onStartOver: () => void;
}) {
  const t = useTranslations("IdeaFlow");
  const missingSet = new Set<string>(missing);

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const text = (name: string) => String(form.get(name) ?? "").trim();

    const candidate = {
      ...Object.fromEntries(
        [...LONG_FIELDS, ...SHORT_FIELDS]
          .map((field) => [field, text(field)] as const)
          .filter(([field, value]) => value || !OPTIONAL_FIELDS.has(field)),
      ),
      stage: text("stage"),
      keywords_tr: splitList(text("keywords_tr"), /,/),
      keywords_en: splitList(text("keywords_en"), /,/),
      ...(text("assumptions") ? { assumptions: splitList(text("assumptions"), /\n/) } : {}),
    };

    const parsed = IdeaDefinitionSchema.safeParse(candidate);
    if (!parsed.success) return onInvalid();
    onConfirm(parsed.data);
  }

  function fieldLabel(field: keyof IdeaDefinition, id: string) {
    const isMissing = missingSet.has(field);
    return (
      <div className="flex flex-col gap-1">
        <label htmlFor={id} className="text-sm font-medium text-foreground">
          {t(`fields.${field}`)}
          {OPTIONAL_FIELDS.has(field) && <span className="font-normal text-muted-foreground"> {t("optional")}</span>}
        </label>
        {isMissing && (
          <p id={`${id}-missing`} className="text-sm text-muted-foreground">
            {t("definition.missingNote")}
          </p>
        )}
      </div>
    );
  }

  const fieldClass = (field: keyof IdeaDefinition) => cn(missingSet.has(field) && "border-dashed border-muted-foreground/70");
  const describedBy = (field: keyof IdeaDefinition, id: string) =>
    missingSet.has(field) ? `${id}-missing` : undefined;

  return (
    <form onSubmit={handleSubmit} className="rounded-xl border border-border bg-card">
      <div className="border-b border-border px-5 py-4">
        <h2 className="text-lg font-semibold text-foreground">{t("definition.title")}</h2>
        <p className="mt-1 text-sm text-muted-foreground">{t("definition.intro")}</p>
      </div>

      <div className="grid gap-5 px-5 py-5 sm:grid-cols-2">
        {SHORT_FIELDS.slice(0, 1).map((field) => (
          <div key={field} className="flex flex-col gap-2 sm:col-span-2">
            {fieldLabel(field, `def-${field}`)}
            <Input
              id={`def-${field}`}
              name={field}
              defaultValue={definition[field] ?? ""}
              required
              maxLength={200}
              disabled={pending}
              aria-describedby={describedBy(field, `def-${field}`)}
              className={fieldClass(field)}
            />
          </div>
        ))}

        {LONG_FIELDS.map((field) => (
          <div key={field} className="flex flex-col gap-2 sm:col-span-2">
            {fieldLabel(field, `def-${field}`)}
            <Textarea
              id={`def-${field}`}
              name={field}
              defaultValue={definition[field] ?? ""}
              required
              rows={2}
              maxLength={2000}
              disabled={pending}
              aria-describedby={describedBy(field, `def-${field}`)}
              className={cn("min-h-16 resize-y", fieldClass(field))}
            />
          </div>
        ))}

        {SHORT_FIELDS.slice(1).map((field) => (
          <div key={field} className="flex flex-col gap-2">
            {fieldLabel(field, `def-${field}`)}
            <Input
              id={`def-${field}`}
              name={field}
              defaultValue={definition[field] ?? ""}
              required={!OPTIONAL_FIELDS.has(field)}
              maxLength={300}
              disabled={pending}
              aria-describedby={describedBy(field, `def-${field}`)}
              className={fieldClass(field)}
            />
          </div>
        ))}

        <div className="flex flex-col gap-2">
          {fieldLabel("stage", "def-stage")}
          <select
            id="def-stage"
            name="stage"
            defaultValue={definition.stage}
            disabled={pending}
            aria-describedby={describedBy("stage", "def-stage")}
            className={cn(
              "h-8 w-full rounded-lg border border-input bg-transparent px-2.5 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 disabled:opacity-50",
              fieldClass("stage"),
            )}
          >
            {IdeaStageSchema.options.map((stage) => (
              <option key={stage} value={stage} className="bg-card">
                {t(`stages.${stage}`)}
              </option>
            ))}
          </select>
        </div>

        {(["keywords_tr", "keywords_en"] as const).map((field) => (
          <div key={field} className="flex flex-col gap-2 sm:col-span-2">
            {fieldLabel(field, `def-${field}`)}
            <Input
              id={`def-${field}`}
              name={field}
              defaultValue={definition[field].join(", ")}
              required
              maxLength={500}
              disabled={pending}
              aria-describedby={`def-${field}-hint`}
            />
            <p id={`def-${field}-hint`} className="text-sm text-muted-foreground">
              {t("definition.keywordsHint")}
            </p>
          </div>
        ))}

        <div className="flex flex-col gap-2 sm:col-span-2">
          {fieldLabel("assumptions", "def-assumptions")}
          <Textarea
            id="def-assumptions"
            name="assumptions"
            defaultValue={(definition.assumptions ?? []).join("\n")}
            rows={2}
            maxLength={2000}
            disabled={pending}
            aria-describedby="def-assumptions-hint"
            className="min-h-16 resize-y"
          />
          <p id="def-assumptions-hint" className="text-sm text-muted-foreground">
            {t("definition.assumptionsHint")}
          </p>
        </div>
      </div>

      <div className="flex flex-col-reverse gap-3 border-t border-border px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
        <Button type="button" variant="ghost" onClick={onStartOver} disabled={pending}>
          {t("startOver")}
        </Button>
        <Button type="submit" size="lg" className="h-10 px-5" disabled={pending} aria-disabled={pending}>
          {pending && <Spinner />}
          {pending ? t("definition.pending") : t("definition.submit")}
        </Button>
      </div>
    </form>
  );
}
