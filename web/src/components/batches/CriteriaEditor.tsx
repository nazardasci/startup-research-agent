"use client";

import { useId } from "react";
import { useTranslations } from "next-intl";
import { PlusIcon, XIcon } from "lucide-react";
import {
  DEFAULT_IMPORTANCE,
  IMPORTANCE_LEVELS,
  MAX_CRITERIA,
  MAX_CRITERION_DESCRIPTION_CHARS,
  MAX_CRITERION_NAME_CHARS,
  MAX_CUSTOM_CRITERIA,
  type BatchCriteriaSet,
} from "@sra/agents/batch-criteria";
import { SCORE_CRITERIA } from "@sra/agents/score";
import type { Criterion } from "@sra/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { canAddCustom, canEnablePreset, selectedCount, type CriteriaDraft, type CustomDraft } from "@/lib/batches/criteria-draft";
import { criteriaColumns } from "@/lib/batches/table";
import { useCriteriaText } from "./useCriteriaText";

// Grup oluşturma: "Değerlendirme kriterleri". 6 hazır kriter varsayılan seçili
// (kapatılabilir), en fazla 4 özel kriter (ad ≤ 40, açıklama ≤ 200 karakter),
// her kriterin önemi 1-5 (varsayılan Orta). Toplam 1-10. Doğrulama sunucuda da
// aynı şemayla yapılır. Grup açıldıktan sonra set değişmez (CriteriaSummary).

const selectClass = "h-9 rounded-lg border border-border bg-card px-2 text-sm text-foreground disabled:opacity-60";

function ImportanceSelect({ id, value, label, disabled, onChange }: { id: string; value: number; label: string; disabled: boolean; onChange: (v: number) => void }) {
  const text = useCriteriaText();
  return (
    <select id={id} aria-label={label} value={value} disabled={disabled} onChange={(e) => onChange(Number(e.target.value))} className={selectClass}>
      {IMPORTANCE_LEVELS.map((level) => (
        <option key={level} value={level}>
          {level} · {text.level(level)}
        </option>
      ))}
    </select>
  );
}

export function CriteriaEditor({ draft, disabled, onChange }: { draft: CriteriaDraft; disabled: boolean; onChange: (draft: CriteriaDraft) => void }) {
  const t = useTranslations("Batches");
  const baseId = useId();
  const count = selectedCount(draft);

  const setPreset = (key: Criterion, patch: Partial<CriteriaDraft["presets"][Criterion]>) =>
    onChange({ ...draft, presets: { ...draft.presets, [key]: { ...draft.presets[key], ...patch } } });
  const setCustom = (id: string, patch: Partial<CustomDraft>) =>
    onChange({ ...draft, custom: draft.custom.map((c) => (c.id === id ? { ...c, ...patch } : c)) });
  const addCustom = () =>
    onChange({
      ...draft,
      custom: [...draft.custom, { id: `${Date.now()}-${draft.custom.length}`, name: "", description: "", importance: DEFAULT_IMPORTANCE }],
    });

  return (
    <fieldset className="flex flex-col gap-4" disabled={disabled}>
      <legend className="mb-1 text-sm font-medium text-foreground">{t("criteria.title")}</legend>
      <p className="text-sm text-muted-foreground">{t("criteria.description")}</p>

      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium text-foreground">{t("criteria.presets")}</span>
        <ul className="flex flex-col divide-y divide-border rounded-lg border border-border">
          {SCORE_CRITERIA.map((key) => {
            const preset = draft.presets[key];
            const name = t(`table.criteria.${key}`);
            return (
              <li key={key} className="flex flex-wrap items-center gap-3 px-3 py-2">
                <label className="flex min-w-40 flex-1 items-center gap-2 text-sm text-foreground">
                  <input
                    type="checkbox"
                    className="size-4 accent-[var(--brand)]"
                    checked={preset.enabled}
                    disabled={disabled || !canEnablePreset(draft, key)}
                    onChange={(e) => setPreset(key, { enabled: e.target.checked })}
                  />
                  {name}
                </label>
                <ImportanceSelect
                  id={`${baseId}-${key}`}
                  value={preset.importance}
                  label={t("criteria.importanceFor", { name })}
                  disabled={disabled || !preset.enabled}
                  onChange={(importance) => setPreset(key, { importance })}
                />
              </li>
            );
          })}
        </ul>
      </div>

      <div className="flex flex-col gap-2">
        <span className="text-sm font-medium text-foreground">{t("criteria.custom")}</span>
        {draft.custom.length > 0 && (
          <ul className="flex flex-col gap-3">
            {draft.custom.map((c, i) => {
              const label = c.name.trim() || t("criteria.customFallback", { n: i + 1 });
              return (
                <li key={c.id} className="flex flex-col gap-3 rounded-lg border border-border px-3 py-3">
                  <div className="flex flex-wrap items-end gap-3">
                    <div className="flex min-w-48 flex-1 flex-col gap-1.5">
                      <Label htmlFor={`${baseId}-name-${c.id}`}>{t("criteria.name")}</Label>
                      <Input
                        id={`${baseId}-name-${c.id}`}
                        value={c.name}
                        maxLength={MAX_CRITERION_NAME_CHARS}
                        placeholder={t("criteria.namePlaceholder")}
                        onChange={(e) => setCustom(c.id, { name: e.target.value })}
                      />
                    </div>
                    <ImportanceSelect
                      id={`${baseId}-imp-${c.id}`}
                      value={c.importance}
                      label={t("criteria.importanceFor", { name: label })}
                      disabled={disabled}
                      onChange={(importance) => setCustom(c.id, { importance })}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => onChange({ ...draft, custom: draft.custom.filter((x) => x.id !== c.id) })}
                      aria-label={t("criteria.remove", { name: label })}
                    >
                      <XIcon aria-hidden="true" />
                    </Button>
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label htmlFor={`${baseId}-desc-${c.id}`}>{t("criteria.descriptionLabel")}</Label>
                    <Textarea
                      id={`${baseId}-desc-${c.id}`}
                      value={c.description}
                      rows={2}
                      maxLength={MAX_CRITERION_DESCRIPTION_CHARS}
                      placeholder={t("criteria.descriptionPlaceholder")}
                      onChange={(e) => setCustom(c.id, { description: e.target.value })}
                    />
                    <span className="self-end text-xs text-muted-foreground tabular-nums">
                      {t("criteria.charCount", { count: c.description.length, max: MAX_CRITERION_DESCRIPTION_CHARS })}
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" variant="outline" className="bg-card" disabled={disabled || !canAddCustom(draft)} onClick={addCustom}>
            <PlusIcon aria-hidden="true" />
            {t("criteria.add")}
          </Button>
          <span className="text-sm text-muted-foreground" aria-live="polite">
            {t("criteria.count", { count, max: MAX_CRITERIA, custom: MAX_CUSTOM_CRITERIA })}
          </span>
        </div>
        <p className="text-sm text-muted-foreground">{t("criteria.textRule")}</p>
      </div>
    </fieldset>
  );
}

/** Mevcut grubun kriter seti, salt okunur ("Belge ekle"): değiştirilemez. */
export function CriteriaSummary({ criteria }: { criteria: BatchCriteriaSet | null }) {
  const t = useTranslations("Batches");
  const text = useCriteriaText();
  return (
    <div className="flex flex-col gap-1">
      <span className="text-sm font-medium text-foreground">{t("criteria.title")}</span>
      <p className="text-sm text-muted-foreground">
        {t("criteria.locked")} {text.formulaNote(criteriaColumns(criteria))}
      </p>
    </div>
  );
}
