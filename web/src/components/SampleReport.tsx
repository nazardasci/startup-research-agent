import { useTranslations } from "next-intl";
import ScoreRing from "@/components/ScoreRing";
import { cn } from "@/lib/utils";

// Statik "örnek rapor önizlemesi" (giriş, kayıt ve karşılama sayfalarında).
// CLAUDE.md kural 5: sahte veri açıkça örnek olarak işaretlenir. Bu yüzden
// üstte "Örnek" etiketi var ve kaynak adı gerçek bir kuruma atfedilmiyor.
const SAMPLE_SCORE = 72;

export default function SampleReport({ className }: { className?: string }) {
  const t = useTranslations("SampleReport");

  return (
    <figure aria-label={t("aria")} className={cn("rounded-xl border border-border bg-card", className)}>
      <div className="flex items-center justify-between gap-3 border-b border-border px-5 py-3">
        <span className="font-heading text-sm font-semibold text-foreground">{t("section")}</span>
        <span className="rounded-sm bg-surface-2 px-1.5 py-0.5 text-xs text-muted-foreground">
          {t("badge")}
        </span>
      </div>

      <div className="px-5 py-5">
        <blockquote className="text-lg leading-relaxed text-foreground">
          {t("claim")} <span className="source-tag align-middle">{t("sourceTag")}</span>
        </blockquote>
        <figcaption className="mt-3 flex items-center gap-2 text-sm text-muted-foreground">
          <span className="source-tag">{t("sourceTag")}</span>
          {t("sourceName")}
        </figcaption>
      </div>

      <div className="rounded-b-xl border-t border-border bg-surface-2/40 px-5 py-5">
        <ScoreRing score={SAMPLE_SCORE} />
      </div>
    </figure>
  );
}
