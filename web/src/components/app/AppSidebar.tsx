import { Suspense } from "react";
import { useTranslations } from "next-intl";
import Brand from "@/components/Brand";
import LocaleSwitcher from "@/components/LocaleSwitcher";
import SignOutButton from "@/components/auth/SignOutButton";
import { cn } from "@/lib/utils";
import NavLinks, { ActiveNavLinks, navItemClass } from "./NavLinks";

const signOutClass = cn(
  navItemClass,
  "w-full text-sidebar-foreground/75 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
);

// Dil seçici adres bilgisi okuduğu için <Suspense> içinde; yüklenene kadar
// aynı boyutta boş bir yer tutucu gösterilir (sayfa kaymasın diye).
function SidebarLocaleSwitcher({ className }: { className?: string }) {
  return (
    <Suspense
      fallback={<span aria-hidden="true" className={cn("inline-block h-7 w-[4.75rem]", className)} />}
    >
      <LocaleSwitcher tone="dark" className={className} />
    </Suspense>
  );
}

// Koyu sol menü. Masaüstünde solda sabit; mobilde sayfanın üstünde yatay çubuk.
export default function AppSidebar() {
  const t = useTranslations("Nav");

  return (
    <aside className="flex flex-col bg-sidebar text-sidebar-foreground md:sticky md:top-0 md:h-dvh md:w-64 md:shrink-0">
      <div className="flex items-center justify-between gap-3 px-4 pt-4 pb-3 md:px-5 md:pt-6 md:pb-8">
        <Brand tone="light" />
        <SidebarLocaleSwitcher className="md:hidden" />
      </div>

      <nav aria-label={t("label")} className="px-3 pb-3 md:flex-1 md:pb-0">
        <ul className="flex gap-1 overflow-x-auto md:flex-col">
          {/* Önce vurgusuz çizilir, adres okununca aktif öğe vurgulanır */}
          <Suspense fallback={<NavLinks active={null} />}>
            <ActiveNavLinks />
          </Suspense>
          {/* Mobilde çıkış, diğer öğelerle aynı satırda */}
          <li className="ml-auto md:hidden">
            <SignOutButton className={signOutClass} />
          </li>
        </ul>
      </nav>

      {/* Masaüstünde dil seçici ve çıkış en altta */}
      <div className="hidden flex-col gap-3 border-t border-sidebar-border p-3 md:flex">
        <SidebarLocaleSwitcher className="self-start" />
        <SignOutButton className={signOutClass} />
      </div>
    </aside>
  );
}
