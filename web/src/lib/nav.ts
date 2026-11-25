// Sol menü öğeleri ve hangi sayfada hangisinin aktif olduğu.
// Bu dosya hiçbir şey import etmez; testte kolayca kullanılır.

export type NavKey = "ideas" | "reports" | "settings";

export const NAV_ITEMS: { key: NavKey; href: string }[] = [
  { key: "ideas", href: "/ideas" },
  { key: "reports", href: "/reports" },
  { key: "settings", href: "/settings" },
];

/** Dil öneki çıkarılmış yola göre aktif menü öğesi (yoksa null). */
export function getActiveNav(path: string): NavKey | null {
  // Ana panel, yeni fikir ve fikir detayı "Fikirler" altında
  if (path === "/ideas" || path.startsWith("/ideas/")) return "ideas";
  if (path === "/reports" || path.startsWith("/reports/")) return "reports";
  if (path === "/settings" || path.startsWith("/settings/")) return "settings";
  return null;
}
