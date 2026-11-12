import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";
import { routing } from "@/i18n/routing";
import { getRouteAccess, splitLocale } from "@/lib/auth/routes";

// Proxy'de (her istekte, sayfa çizilmeden önce) çalışır:
// 1. Süresi dolmak üzere olan Supabase oturumunu yeniler ve çerezleri yazar.
// 2. Giriş yapmamış kullanıcıyı korumalı sayfalardan /login'e yönlendirir.
// 3. Giriş yapmış kullanıcıyı /login ve /signup'tan /ideas'a yönlendirir.
//
// Not: Bu sadece hızlı bir ön kontrol. Asıl güvenlik veritabanındaki RLS'te ve
// sayfaların/Server Action'ların kullanıcıyı tekrar kontrol etmesinde.
export async function updateSession(request: NextRequest, response: NextResponse) {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!url || !publishableKey) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL veya NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY eksik (web/.env.local).",
    );
  }

  const supabase = createServerClient(url, publishableKey, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(cookiesToSet, headers) {
        // Yenilenen oturum çerezlerini yanıta yaz (sayfa da aynı istekte bunları görür)
        cookiesToSet.forEach(({ name, value, options }) =>
          response.cookies.set(name, value, options),
        );
        // Oturum çerezi içeren yanıtın önbelleğe alınmaması için gelen başlıklar
        Object.entries(headers).forEach(([key, value]) => response.headers.set(key, value));
      },
    },
  });

  // getClaims oturum token'ını doğrular (gerekirse yeniler). Sahte çerezle geçilemez.
  const { data } = await supabase.auth.getClaims();
  const isLoggedIn = Boolean(data?.claims);

  const { locale, path } = splitLocale(
    request.nextUrl.pathname,
    routing.locales,
    routing.defaultLocale,
  );
  const access = getRouteAccess(path);

  if (!isLoggedIn && access === "protected") {
    return redirectKeepingCookies(request, response, `/${locale}/login`);
  }
  if (isLoggedIn && access === "guest-only") {
    return redirectKeepingCookies(request, response, `/${locale}/ideas`);
  }
  return response;
}

// Yönlendirirken, az önce yazılan oturum çerezleri kaybolmasın
function redirectKeepingCookies(request: NextRequest, from: NextResponse, target: string) {
  const redirect = NextResponse.redirect(new URL(target, request.url));
  from.cookies.getAll().forEach((cookie) => redirect.cookies.set(cookie));
  const cacheControl = from.headers.get("cache-control");
  if (cacheControl) redirect.headers.set("cache-control", cacheControl);
  return redirect;
}
