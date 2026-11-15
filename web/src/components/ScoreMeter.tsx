import { useTranslations } from "next-intl";
import { clampScore, getScoreBand, SCORE_MAX, type ScoreBand } from "@/lib/score";
import { cn } from "@/lib/utils";

// Puan renkleri sadece burada kullanılır (globals.css kuralı).
const BAND_BAR: Record<ScoreBand, string> = {
  good: "bg-score-good",
  medium: "bg-score-medium",
  weak: "bg-score-weak",
};

/**
 * Fizibilite puanı göstergesi: "72/100 · İyi" + ince çubuk.
 * Metin mürekkep renginde kalır (kontrast); renk sadece çubukta ve noktada.
 * size="sm": liste satırları için tek satırlık sade sürüm.
 */
export default function ScoreMeter({
  score,
  size = "md",
  className,
}: {
  score: number;
  size?: "sm" | "md";
  className?: string;
}) {
  const t = useTranslations("Score");
  const value = clampScore(score);
  const band = getScoreBand(value);
  const label = t("aria", { score: value, max: SCORE_MAX, band: t(`bands.${band}`) });

  if (size === "sm") {
    return (
      <span className={cn("inline-flex items-center gap-2 text-sm text-foreground", className)}>
        <span aria-hidden="true" className={cn("size-2 rounded-full", BAND_BAR[band])} />
        <span className="sr-only">{label}</span>
        <span aria-hidden="true">
          <span className="tabular-nums">{t("value", { score: value, max: SCORE_MAX })}</span>
          <span className="mx-1.5 text-muted-foreground">·</span>
          {t(`bands.${band}`)}
        </span>
      </span>
    );
  }

  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-xs text-muted-foreground">{t("label")}</span>
        <span className="text-sm text-foreground">
          <span className="sr-only">{label}</span>
          <span aria-hidden="true">
            <span className="font-heading text-xl font-semibold tabular-nums">{value}</span>
            <span className="text-muted-foreground">/{SCORE_MAX}</span>
            <span className="mx-1.5 text-muted-foreground">·</span>
            {t(`bands.${band}`)}
          </span>
        </span>
      </div>
      <div aria-hidden="true" className="h-1.5 w-full overflow-hidden rounded-full bg-muted">
        <div className={cn("h-full rounded-full", BAND_BAR[band])} style={{ width: `${value}%` }} />
      </div>
    </div>
  );
}
