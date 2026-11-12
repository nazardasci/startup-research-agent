"use client";

import { useLocale, useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { cn } from "@/lib/utils";

// TR / EN seçici. Adres bilgisi okuduğu için dinamik sayfalarda <Suspense>
// içinde kullanılmalı (bkz. LocaleSwitcherSlot).
export default function LocaleSwitcher({ className }: { className?: string }) {
  const t = useTranslations("LocaleSwitcher");
  const currentLocale = useLocale();
  const pathname = usePathname();

  return (
    <nav aria-label={t("label")} className={cn("flex items-center gap-1 text-sm", className)}>
      {routing.locales.map((locale, i) => {
        const active = locale === currentLocale;
        return (
          <span key={locale} className="flex items-center gap-1">
            {i > 0 && (
              <span aria-hidden="true" className="text-border">
                /
              </span>
            )}
            <Link
              href={pathname}
              locale={locale}
              aria-current={active ? "true" : undefined}
              className={cn(
                "rounded-sm px-1 py-0.5",
                active
                  ? "font-medium text-foreground underline decoration-brand underline-offset-4"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t(locale)}
            </Link>
          </span>
        );
      })}
    </nav>
  );
}
