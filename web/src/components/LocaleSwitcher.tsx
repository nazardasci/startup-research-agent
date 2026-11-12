"use client";

import { useLocale, useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { cn } from "@/lib/utils";

// TR / EN seçici (iki parçalı düğme görünümünde).
// tone="dark": koyu zemin üzerinde (sol menü) kullanmak için.
export default function LocaleSwitcher({
  className,
  tone = "light",
}: {
  className?: string;
  tone?: "light" | "dark";
}) {
  const t = useTranslations("LocaleSwitcher");
  const currentLocale = useLocale();
  const pathname = usePathname();
  const dark = tone === "dark";

  return (
    <nav
      aria-label={t("label")}
      className={cn(
        "inline-flex rounded-lg border p-0.5 text-xs font-semibold",
        dark ? "border-sidebar-border bg-sidebar-accent" : "border-border bg-card",
        className,
      )}
    >
      {routing.locales.map((locale) => {
        const active = locale === currentLocale;
        return (
          <Link
            key={locale}
            href={pathname}
            locale={locale}
            aria-current={active ? "true" : undefined}
            className={cn(
              "rounded-md px-2.5 py-1 outline-none transition-colors focus-visible:ring-3 focus-visible:ring-ring/50",
              dark
                ? active
                  ? "bg-paper text-ink"
                  : "text-sidebar-foreground/70 hover:text-sidebar-foreground"
                : active
                  ? "bg-ink text-paper"
                  : "text-muted-foreground hover:bg-accent hover:text-ink",
            )}
          >
            {t(locale)}
          </Link>
        );
      })}
    </nav>
  );
}
