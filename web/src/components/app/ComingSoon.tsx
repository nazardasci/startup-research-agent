import { HammerIcon } from "lucide-react";
import { useTranslations } from "next-intl";

// Henüz yapılmamış sayfalar için yer tutucu kutu
export default function ComingSoon() {
  const t = useTranslations("Common");
  return (
    <div className="flex flex-col items-center rounded-2xl border border-dashed border-input bg-card px-6 py-14 text-center">
      <span className="grid size-11 place-items-center rounded-xl bg-brand-soft text-brand">
        <HammerIcon className="size-5" aria-hidden="true" />
      </span>
      <p className="mt-4 font-semibold text-ink">{t("comingSoonTitle")}</p>
      <p className="mt-1 max-w-sm text-sm text-muted-foreground">{t("comingSoon")}</p>
    </div>
  );
}
