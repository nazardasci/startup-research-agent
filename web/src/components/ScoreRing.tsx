import { useTranslations } from "next-intl";
import { clampScore, getScoreBand, SCORE_MAX, type ScoreBand } from "@/lib/score";
import { cn } from "@/lib/utils";

// Puan renkleri sadece fizibilite puanında kullanılır (globals.css kuralı).
const BAND_STROKE: Record<ScoreBand, string> = {
  good: "stroke-score-good",
  medium: "stroke-score-medium",
  weak: "stroke-score-weak",
};

const SIZE = 112;
const STROKE = 8;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

/**
 * Fizibilite puanı halkası: ortada "72/100", halka puan bandının renginde.
 * Parlama (shadow-glow) sadece ana butonda ve bu halkada kullanılır.
 * Puanı kod hesaplar (CLAUDE.md kural 3); bu bileşen sadece gösterir.
 */
export default function ScoreRing({ score, className }: { score: number; className?: string }) {
  const t = useTranslations("Score");
  const value = clampScore(score);
  const band = getScoreBand(value);
  const offset = CIRCUMFERENCE * (1 - value / SCORE_MAX);

  return (
    <div className={cn("flex items-center gap-4", className)}>
      <span className="sr-only">
        {t("aria", { score: value, max: SCORE_MAX, band: t(`bands.${band}`) })}
      </span>
      <div aria-hidden="true" className="relative size-28 shrink-0 rounded-full shadow-glow">
        <svg viewBox={`0 0 ${SIZE} ${SIZE}`} className="size-full -rotate-90">
          <circle
            cx={SIZE / 2}
            cy={SIZE / 2}
            r={RADIUS}
            fill="none"
            strokeWidth={STROKE}
            className="stroke-surface-2"
          />
          <circle
            cx={SIZE / 2}
            cy={SIZE / 2}
            r={RADIUS}
            fill="none"
            strokeWidth={STROKE}
            strokeLinecap="round"
            strokeDasharray={CIRCUMFERENCE}
            strokeDashoffset={offset}
            className={BAND_STROKE[band]}
          />
        </svg>
        <span className="absolute inset-0 flex flex-col items-center justify-center leading-none">
          <span className="font-heading text-3xl font-semibold tabular-nums text-foreground">{value}</span>
          <span className="mt-1 text-xs text-muted-foreground">/{SCORE_MAX}</span>
        </span>
      </div>
      <div aria-hidden="true" className="flex flex-col gap-1">
        <span className="text-sm text-muted-foreground">{t("label")}</span>
        <span className="font-medium text-foreground">{t(`bands.${band}`)}</span>
      </div>
    </div>
  );
}
