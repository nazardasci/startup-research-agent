import { getScoreBand, type ScoreBand } from "@/lib/score";
import { cn } from "@/lib/utils";

// Kriter puanı çubuğu (1-5). Renk, toplam puanla aynı formülün bandından gelir;
// değer yanında yazıyla da gösterilir (renk tek başına bilgi taşımaz).
const BAND_BAR: Record<ScoreBand, string> = {
  good: "bg-score-good",
  medium: "bg-score-medium",
  weak: "bg-score-weak",
};

const MAX = 5;

export default function CriterionBar({ value, label, className }: { value: number; label: string; className?: string }) {
  const band = getScoreBand(((value - 1) / (MAX - 1)) * 100);
  return (
    <span className={cn("flex items-center gap-2.5", className)}>
      <span aria-hidden="true" className="criterion-track h-1.5 min-w-16 flex-1 overflow-hidden rounded-full bg-surface-2">
        <span className={cn("block h-full rounded-full", BAND_BAR[band])} style={{ width: `${(value / MAX) * 100}%` }} />
      </span>
      <span className="shrink-0 font-mono text-sm text-foreground tabular-nums">{label}</span>
    </span>
  );
}
