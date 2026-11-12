import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

// Logo yazısı: başlık yazı tipiyle (Sora) "Startup Research Agent"
export default function Brand({ className }: { className?: string }) {
  const t = useTranslations("Brand");

  return (
    <Link
      href="/"
      className={cn(
        "rounded-sm font-heading text-lg font-semibold tracking-tight text-foreground sm:text-xl",
        className,
      )}
    >
      {t("name")}
    </Link>
  );
}
