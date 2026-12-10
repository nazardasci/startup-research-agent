// Sol menü öğeleri ve hangi sayfada hangisinin aktif olduğu.
// Bu dosya hiçbir şey import etmez; testte kolayca kullanılır.

export type NavKey = "ideas" | "batches" | "reports" | "settings";

/** restricted: sadece izinli hesaplara gösterilir (toplu değerlendirme, SRA_BATCH_USER_IDS) */
export const NAV_ITEMS: { key: NavKey; href: string; restricted?: boolean }[] = [
  { key: "ideas", href: "/ideas" },
  { key: "batches", href: "/batches", restricted: true },
  { key: "reports", href: "/reports" },
  { key: "settings", href: "/settings" },
];

/** Kullanıcının göreceği menü öğeleri. canBatch: hesap toplu değerlendirme listesinde. */
export function navItemsFor(canBatch: boolean) {
  return NAV_ITEMS.filter((item) => !item.restricted || canBatch);
}

/** Dil öneki çıkarılmış yola göre aktif menü öğesi (yoksa null). */
export function getActiveNav(path: string): NavKey | null {
  // Ana panel, yeni fikir ve fikir detayı "Fikirler" altında
  if (path === "/ideas" || path.startsWith("/ideas/")) return "ideas";
  if (path === "/batches" || path.startsWith("/batches/")) return "batches";
  if (path === "/reports" || path.startsWith("/reports/")) return "reports";
  if (path === "/settings" || path.startsWith("/settings/")) return "settings";
  return null;
}
