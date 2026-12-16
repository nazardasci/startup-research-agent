import { useLocale, useTranslations } from "next-intl";
import { CircleAlertIcon } from "lucide-react";
import type { Plausibility, PlausibilityClaim } from "@sra/shared";
import { claimAnchor, flaggedClaims, showModelNote } from "@/lib/reports/plausibility";
import { cn } from "@/lib/utils";

// Rakam makullük kontrolü: raporun başında "N rakam kontrol edilmeli" özeti ve
// şüpheli rakamın yanında uyarı işareti. Puanı değiştirmez, sadece işaretler.
// Kontrol sonucu olmayan (eski) raporlarda hiçbir şey çizilmez.
// Sunucu ve tarayıcı bileşenlerinde kullanılabilir (sadece çeviri kancaları).

type Translate = ReturnType<typeof useTranslations<"Plausibility">>;

function reasonsText(t: Translate, claim: PlausibilityClaim): string {
  return claim.reasons.map((r) => t(`reasons.${r}`)).join(" ");
}

/** Raporun başındaki özet; kontrol yoksa (eski rapor) ya da hiç rakam yoksa hiçbir şey */
export function PlausibilitySummary({ plausibility, className }: { plausibility?: Plausibility | null; className?: string }) {
  const t = useTranslations("Plausibility");
  const locale = useLocale();
  if (!plausibility || plausibility.claims.length === 0) return null;
  const flagged = flaggedClaims(plausibility);
  if (!flagged.length) {
    return <p className={cn("text-sm text-muted-foreground", className)}>{t("allClear", { count: plausibility.claims.length })}</p>;
  }
  const notes = showModelNote(plausibility, locale);
  return (
    <section
      id="plausibility"
      aria-labelledby="plausibility-title"
      className={cn("flex flex-col gap-2 rounded-xl border border-score-medium/50 bg-score-medium/5 p-4", className)}
    >
      <h2 id="plausibility-title" className="flex items-center gap-2 font-medium text-foreground">
        <CircleAlertIcon className="size-4 shrink-0 text-score-medium" aria-hidden="true" />
        {t("summary", { count: flagged.length })}
      </h2>
      <p className="max-w-[72ch] text-sm text-muted-foreground">{t("summaryDetail")}</p>
      {(plausibility.model_step === "skipped_budget" || plausibility.model_step === "failed") && (
        <p className="max-w-[72ch] text-sm text-muted-foreground">{t(`modelStep.${plausibility.model_step}`)}</p>
      )}
      <details open={flagged.length <= 5}>
        <summary className="cursor-pointer text-sm text-brand hover:text-brand-hover">{t("show", { count: flagged.length })}</summary>
        <ul className="mt-2 flex flex-col divide-y divide-border border-y border-border text-sm">
          {flagged.map((claim) => (
            <li key={claim.id} id={claimAnchor(claim)} tabIndex={-1} className="flex scroll-mt-20 flex-col gap-0.5 py-2 outline-none">
              <span className="flex flex-wrap items-baseline gap-x-2">
                <span className="font-medium tabular-nums text-foreground">{claim.quote}</span>
                <span className={cn("text-xs font-medium", claim.status === "suspicious" ? "text-score-weak" : "text-muted-foreground")}>
                  {t(`status.${claim.status}`)}
                </span>
                <span className="text-xs text-muted-foreground">{t(`metric.${claim.metric}`)}</span>
              </span>
              <span className="max-w-[72ch] text-muted-foreground">{reasonsText(t, claim)}</span>
              {notes && claim.note && <span className="max-w-[72ch] text-muted-foreground">{t("modelNote", { note: claim.note })}</span>}
            </li>
          ))}
        </ul>
      </details>
    </section>
  );
}

/** Şüpheli rakamın yanındaki işaret: özetteki satıra gider; açıklama başlıkta ve ekran okuyucuda */
export function PlausibilityMark({ claims }: { claims: readonly PlausibilityClaim[] }) {
  const t = useTranslations("Plausibility");
  if (!claims.length) return null;
  const explanation = claims.map((c) => `${c.quote}: ${t(`status.${c.status}`)}. ${reasonsText(t, c)}`).join(" ");
  const label = t("mark", { explanation });
  return (
    <a
      href={`#${claimAnchor(claims[0])}`}
      title={label}
      aria-label={label}
      data-plausibility={claims.map((c) => c.status).join(" ")}
      className="ml-1 inline-flex items-center align-[-2px] text-score-medium no-underline hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring"
    >
      <CircleAlertIcon className="size-3.5" aria-hidden="true" />
    </a>
  );
}
