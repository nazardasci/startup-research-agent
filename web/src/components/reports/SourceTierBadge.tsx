import { useTranslations } from "next-intl";
import { sourceTier, type MarketRegion } from "@sra/shared";
import { cn } from "@/lib/utils";

// Kaynağın yanında küçük sınıf etiketi: Resmî / Araştırma / Haber / Diğer.
// Sınıfı kod belirler, adresten hesaplanır (packages/shared/src/source-tiers.ts, docs/scoring.md).

/** region: raporun hedef pazar bölgesi (kaynak listesi bölgeye göre; yoksa TR) */
export default function SourceTierBadge({ url, region, className }: { url: string; region?: MarketRegion; className?: string }) {
  const t = useTranslations("SourceTier");
  const tier = sourceTier(url, region);
  const label = t(tier);
  return (
    <span
      title={t("label", { tier: label })}
      className={cn(
        "inline-flex shrink-0 items-center rounded-sm px-1 py-px text-[0.6875rem] leading-tight font-medium",
        tier === "A" || tier === "B" ? "bg-brand/10 text-brand" : "bg-surface-2 text-muted-foreground",
        className,
      )}
    >
      {label}
    </span>
  );
}
