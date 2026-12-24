"use client";

import { useTranslations } from "next-intl";
import type { MarketRegion } from "@sra/shared";
import { cn } from "@/lib/utils";

// "Hedef pazar: ABD / Türkiye" seçimi (yeni fikir ve yeni toplu grup). Varsayılan ABD
// (DEFAULT_FORM_REGION). Seçim fikre / gruba yazılır ve sonra değişmez (docs/regions.md).

/** Formlarda varsayılan seçim (API'nin varsayılanı TR'dir: mobil ve eski istemciler) */
export const DEFAULT_FORM_REGION: MarketRegion = "US";

const OPTIONS: readonly MarketRegion[] = ["US", "TR"];

export default function MarketRegionSelect({
  value,
  onChange,
  disabled,
  id = "market-region",
}: {
  value: MarketRegion;
  onChange: (region: MarketRegion) => void;
  disabled?: boolean;
  id?: string;
}) {
  const t = useTranslations("MarketRegion");
  return (
    <fieldset className="flex flex-wrap items-center gap-3" aria-describedby={`${id}-hint`}>
      <legend className="sr-only">{t("label")}</legend>
      <span aria-hidden="true" className="text-sm font-medium text-foreground">
        {t("label")}
      </span>
      <div className="inline-flex w-fit gap-1 rounded-lg border border-border bg-card p-1">
        {OPTIONS.map((region) => (
          <label
            key={region}
            className={cn(
              "cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring/50",
              value === region ? "bg-brand/10 text-foreground" : "text-muted-foreground hover:bg-surface-2 hover:text-foreground",
              disabled && "cursor-not-allowed opacity-50",
            )}
          >
            <input
              type="radio"
              name={id}
              value={region}
              checked={value === region}
              disabled={disabled}
              onChange={() => onChange(region)}
              className="sr-only"
            />
            {t(`options.${region}`)}
          </label>
        ))}
      </div>
      <span id={`${id}-hint`} className="text-xs text-muted-foreground">
        {t("hint")}
      </span>
    </fieldset>
  );
}
