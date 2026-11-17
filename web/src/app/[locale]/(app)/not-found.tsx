import { useTranslations } from "next-intl";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";

// Fikir veya rapor bulunamadı (yanlış id ya da başka kullanıcının kaydı; RLS)
export default function AppNotFound() {
  const t = useTranslations("AppStatus.notFound");
  return (
    <div className="flex flex-col items-start gap-4 border-y border-border py-8">
      <div>
        <h1 className="text-xl font-semibold text-foreground">{t("title")}</h1>
        <p className="mt-1 text-muted-foreground">{t("description")}</p>
      </div>
      <div className="flex flex-wrap gap-3">
        <Link href="/ideas" className={buttonVariants()}>
          {t("home")}
        </Link>
        <Link href="/reports" className={buttonVariants({ variant: "outline" })}>
          {t("reports")}
        </Link>
      </div>
    </div>
  );
}
