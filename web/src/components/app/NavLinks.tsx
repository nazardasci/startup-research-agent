"use client";

import { FilePlus2Icon, FilesIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { getActiveNav, NAV_ITEMS, type NavKey } from "@/lib/nav";
import { cn } from "@/lib/utils";

const ICONS: Record<NavKey, typeof FilesIcon> = {
  newIdea: FilePlus2Icon,
  myReports: FilesIcon,
};

// Menüdeki tek bir öğenin görünümü (bağlantı ve çıkış düğmesi ortak kullanır)
export const navItemClass =
  "flex shrink-0 items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium outline-none transition-colors focus-visible:ring-3 focus-visible:ring-sidebar-ring/60";

/** Menü bağlantıları; active verilen öğe vurgulanır. */
export default function NavLinks({ active }: { active: NavKey | null }) {
  const t = useTranslations("Nav");

  return (
    <>
      {NAV_ITEMS.map(({ key, href }) => {
        const Icon = ICONS[key];
        const isActive = key === active;
        return (
          <li key={key}>
            <Link
              href={href}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                navItemClass,
                isActive
                  ? "bg-sidebar-primary text-sidebar-primary-foreground"
                  : "text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
              )}
            >
              <Icon className="size-4" aria-hidden="true" />
              {t(key)}
            </Link>
          </li>
        );
      })}
    </>
  );
}

/**
 * Adrese bakıp aktif öğeyi vurgulayan sürüm.
 * Adres bilgisi okuduğu için <Suspense> içinde kullanılmalı (cacheComponents).
 */
export function ActiveNavLinks() {
  return <NavLinks active={getActiveNav(usePathname())} />;
}
