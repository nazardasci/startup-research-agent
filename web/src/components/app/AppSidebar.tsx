import { Suspense } from "react";
import { useTranslations } from "next-intl";
import Brand from "@/components/Brand";
import LocaleSwitcherSlot from "@/components/LocaleSwitcherSlot";
import SignOutButton from "@/components/auth/SignOutButton";
import { cn } from "@/lib/utils";
import { getCurrentUser } from "@/lib/auth/user";
import { batchAccess } from "@/lib/batches/server";
import { isAdminUser } from "@/lib/orgs/policy";
import NavLinks, { ActiveNavLinks, navItemClass } from "./NavLinks";
import SidebarUser from "./SidebarUser";

const signOutClass = cn(navItemClass, "w-full text-muted-foreground hover:bg-surface-2 hover:text-foreground");

// Zeminden bir ton açık (#0F1726) ince yan menü; içerikten ince bir çizgiyle ayrılır.
// Masaüstünde solda sabit, mobilde sayfanın üstünde yatay çubuk.
export default function AppSidebar() {
  const t = useTranslations("Nav");

  return (
    <aside className="flex flex-col border-b border-border bg-rail md:sticky md:top-0 md:h-dvh md:w-56 md:shrink-0 md:border-r md:border-b-0 print:hidden">
      <div className="flex items-center justify-between gap-3 px-4 pt-4 pb-2 md:px-5 md:pt-6 md:pb-6">
        <Brand className="text-lg sm:text-lg" />
        <LocaleSwitcherSlot className="md:hidden" />
      </div>

      <nav aria-label={t("label")} className="px-2.5 pb-3 md:flex-1 md:pb-0">
        <ul className="flex gap-1 overflow-x-auto md:flex-col">
          {/* Önce vurgusuz çizilir, adres okununca aktif öğe vurgulanır */}
          <Suspense fallback={<NavLinks active={null} />}>
            <SidebarNav />
          </Suspense>
          {/* Mobilde çıkış, diğer öğelerle aynı satırda */}
          <li className="ml-auto md:hidden">
            <SignOutButton className={signOutClass} />
          </li>
        </ul>
      </nav>

      {/* Masaüstünde en altta: kullanıcı, dil seçici, çıkış */}
      <div className="hidden flex-col gap-3 border-t border-border px-2.5 py-4 md:flex">
        <Suspense fallback={<div className="h-9" aria-hidden="true" />}>
          <SidebarUser />
        </Suspense>
        <LocaleSwitcherSlot className="px-1.5" />
        <SignOutButton className={signOutClass} />
      </div>
    </aside>
  );
}

/**
 * Menü: hesap izinliyse (SRA_BATCH_USER_IDS) ya da bir kurumun üyesiyse "Toplu değerlendirme";
 * yöneticiyse (SRA_ADMIN_USER_IDS) "Yönetim" de görünür.
 */
async function SidebarNav() {
  const user = await getCurrentUser();
  const access = await batchAccess(user?.id);
  return <ActiveNavLinks batches={access.ok} admin={isAdminUser(user?.id, process.env)} />;
}
