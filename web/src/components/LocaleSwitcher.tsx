"use client";

import { useLocale, useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { cn } from "@/lib/utils";

// TR / EN seçici (iki parçalı düğme görünümünde)
export default function LocaleSwitcher({ className }: { className?: string }) {
  const t = useTranslations("LocaleSwitcher");
  const currentLocale = useLocale();
  const pathname = usePathname();

  return (
    <nav
      aria-label={t("label")}
      className={cn(
        "inline-flex rounded-lg border border-border bg-card p-0.5 text-xs font-semibold",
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
              active ? "bg-ink text-paper" : "text-muted-foreground hover:bg-accent hover:text-ink",
            )}
          >
            {t(locale)}
          </Link>
        );
      })}
    </nav>
  );
}
