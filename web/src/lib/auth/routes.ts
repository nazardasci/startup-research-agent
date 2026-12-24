// Hangi sayfa herkese açık, hangisi giriş gerektirir?
// Bu dosya hiçbir şey import etmez; böylece proxy'de ve testlerde kolayca kullanılır.

// Giriş yapmadan açılabilen sayfalar (dil öneki olmadan)
const PUBLIC_PATHS = ["/", "/login", "/signup"];
// /auth/... (e-posta onayı, hata sayfası), /share/<token> (salt okunur paylaşılan rapor) ve
// /invite/<token> (kurum daveti: kayıt ya da giriş yapmış kullanıcının katılması) açık
const PUBLIC_PREFIXES = ["/auth/", "/share/", "/invite/"];
// Giriş yapmış kullanıcının görmesine gerek olmayan sayfalar
const GUEST_ONLY_PATHS = ["/login", "/signup"];

export type RouteAccess = "public" | "guest-only" | "protected";

/**
 * "/tr/ideas" gibi bir adresi dil ve sayfa yolu olarak ayırır.
 * Dil tanınmıyorsa varsayılan dil kullanılır.
 */
export function splitLocale(
  pathname: string,
  locales: readonly string[],
  defaultLocale: string,
): { locale: string; path: string } {
  const [, first = "", ...rest] = pathname.split("/");
  if (!locales.includes(first)) {
    return { locale: defaultLocale, path: pathname || "/" };
  }
  const path = "/" + rest.join("/");
  // "/tr/ideas/" -> "/ideas"
  return { locale: first, path: path.length > 1 ? path.replace(/\/+$/, "") : path };
}

/** Dil öneki çıkarılmış bir sayfa yolunun erişim türü. Varsayılan: korumalı. */
export function getRouteAccess(path: string): RouteAccess {
  if (GUEST_ONLY_PATHS.includes(path)) return "guest-only";
  if (PUBLIC_PATHS.includes(path)) return "public";
  if (PUBLIC_PREFIXES.some((prefix) => path.startsWith(prefix))) return "public";
  return "protected";
}
