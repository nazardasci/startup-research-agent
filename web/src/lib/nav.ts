// Sol menü öğeleri ve hangi sayfada hangisinin aktif olduğu.
// Bu dosya hiçbir şey import etmez; testte kolayca kullanılır.

export type NavKey = "ideas" | "batches" | "reports" | "settings" | "admin";

/**
 * restricted: sadece izinli hesaplara (toplu değerlendirme: SRA_BATCH_USER_IDS ya da kurum üyesi);
 * admin: sadece yöneticilere (SRA_ADMIN_USER_IDS).
 */
export const NAV_ITEMS: { key: NavKey; href: string; restricted?: boolean; admin?: boolean }[] = [
  { key: "ideas", href: "/ideas" },
  { key: "batches", href: "/batches", restricted: true },
  { key: "reports", href: "/reports" },
  { key: "settings", href: "/settings" },
  { key: "admin", href: "/admin", admin: true },
];

/** Kullanıcının göreceği menü öğeleri. canBatch: toplu değerlendirme; isAdmin: yönetim. */
export function navItemsFor(canBatch: boolean, isAdmin = false) {
  return NAV_ITEMS.filter((item) => (!item.restricted || canBatch) && (!item.admin || isAdmin));
}

/** Dil öneki çıkarılmış yola göre aktif menü öğesi (yoksa null). */
export function getActiveNav(path: string): NavKey | null {
  // Ana panel, yeni fikir ve fikir detayı "Fikirler" altında
  if (path === "/ideas" || path.startsWith("/ideas/")) return "ideas";
  if (path === "/batches" || path.startsWith("/batches/")) return "batches";
  if (path === "/reports" || path.startsWith("/reports/")) return "reports";
  if (path === "/settings" || path.startsWith("/settings/")) return "settings";
  if (path === "/admin" || path.startsWith("/admin/")) return "admin";
  return null;
}
