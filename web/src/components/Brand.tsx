import { useTranslations } from "next-intl";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

// Logo: kiremit renkli kare işaret + "Startup Research Agent" yazısı.
// tone="light": koyu zemin üzerinde (ör. sol menü) kullanmak için.
export default function Brand({
  className,
  tone = "dark",
}: {
  className?: string;
  tone?: "dark" | "light";
}) {
  const t = useTranslations("Brand");

  return (
    <Link
      href="/"
      className={cn(
        "inline-flex items-center gap-2.5 rounded-md font-semibold tracking-tight outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
        tone === "dark" ? "text-ink" : "text-paper",
        className,
      )}
    >
      <span
        aria-hidden="true"
        className="grid size-8 place-items-center rounded-lg bg-brand text-sm font-bold text-white shadow-sm"
      >
        {t("mark")}
      </span>
      <span className="text-base sm:text-lg">{t("name")}</span>
    </Link>
  );
}
