"use client";

import { FileTextIcon, LayersIcon, NotebookPenIcon, SettingsIcon, ShieldIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import { Link, usePathname } from "@/i18n/navigation";
import { getActiveNav, navItemsFor, type NavKey } from "@/lib/nav";
import { cn } from "@/lib/utils";

const ICONS: Record<NavKey, typeof FileTextIcon> = {
  ideas: NotebookPenIcon,
  batches: LayersIcon,
  reports: FileTextIcon,
  settings: SettingsIcon,
  admin: ShieldIcon,
};

// Menüdeki tek bir öğenin görünümü (bağlantı ve çıkış düğmesi ortak kullanır)
export const navItemClass =
  "flex shrink-0 items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm transition-colors";

/** Menü bağlantıları; active verilen öğe vurgulanır. batches: izinli hesapta "Toplu değerlendirme" görünür. */
export default function NavLinks({ active, batches = false, admin = false }: { active: NavKey | null; batches?: boolean; admin?: boolean }) {
  const t = useTranslations("Nav");

  return (
    <>
      {navItemsFor(batches, admin).map(({ key, href }) => {
        const Icon = ICONS[key];
        const isActive = key === active;
        return (
          <li key={key}>
            <Link
              href={href}
              aria-current={isActive ? "page" : undefined}
              className={cn(
                navItemClass,
                // Aktif öğe: camgöbeği sol çizgi + hafif zemin. Pasif öğelerde
                // aynı genişlikte şeffaf çizgi var, metin kaymasın diye.
                "rounded-l-none border-l-2",
                isActive
                  ? "border-brand bg-brand/10 font-medium text-foreground"
                  : "border-transparent text-muted-foreground hover:bg-surface-2 hover:text-foreground",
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
export function ActiveNavLinks({ batches = false, admin = false }: { batches?: boolean; admin?: boolean }) {
  return <NavLinks active={getActiveNav(usePathname())} batches={batches} admin={admin} />;
}
