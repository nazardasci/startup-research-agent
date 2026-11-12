// Sol menü öğeleri ve hangi sayfada hangisinin aktif olduğu.
// Bu dosya hiçbir şey import etmez; testte kolayca kullanılır.

export type NavKey = "newIdea" | "myReports";

export const NAV_ITEMS: { key: NavKey; href: string }[] = [
  { key: "newIdea", href: "/ideas/new" },
  { key: "myReports", href: "/ideas" },
];

/** Dil öneki çıkarılmış yola göre aktif menü öğesi (yoksa null). */
export function getActiveNav(path: string): NavKey | null {
  if (path === "/ideas/new") return "newIdea";
  // Fikir listesi, fikir detayı ve rapor sayfaları "Raporlarım" altında
  if (path === "/ideas" || path.startsWith("/ideas/") || path.startsWith("/reports/")) {
    return "myReports";
  }
  return null;
}
