import { useTranslations } from "next-intl";
import type { ReportRegion } from "@sra/shared";
import { regionOf } from "@/lib/market-region";
import { cn } from "@/lib/utils";

// Raporun hedef pazar bölgesi ve para birimi; varsa bölge notları (kod yazar, ör. SBIR/STTR
// uygunluğu). Bölge kaydı olmayan eski rapor TR / TRY sayılır (docs/regions.md).

export default function RegionLine({
  region,
  notes,
  className,
}: {
  region: ReportRegion | undefined;
  notes?: string[];
  className?: string;
}) {
  const t = useTranslations("MarketRegion");
  const { code, currency } = regionOf(region);
  return (
    <div className={cn("flex flex-col gap-2", className)}>
      <p className="text-sm text-muted-foreground">{t("reportLine", { region: t(`options.${code}`), currency })}</p>
      {notes?.length ? (
        <div role="note" className="rounded-md border border-border bg-surface-2 px-3 py-2 text-sm text-foreground">
          <span className="font-medium">{t("notesTitle")}:</span> {notes.join(" ")}
        </div>
      ) : null}
    </div>
  );
}
