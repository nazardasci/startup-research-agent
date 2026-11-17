import createMiddleware from "next-intl/middleware";
import type { NextRequest } from "next/server";
import { routing } from "./i18n/routing";
import { updateSession } from "./lib/supabase/proxy";
import { allowShareRequest } from "./lib/share/rate-limit";
import en from "../messages/en.json";
import tr from "../messages/tr.json";

// Dil yönlendirmesi: "/" gibi dil içermeyen adresleri "/tr" veya "/en"e yönlendirir
const handleI18nRouting = createMiddleware(routing);

// Paylaşılan rapor sayfası (/tr/share/<token>, /en/share/<token>)
const SHARE_PAGE = /^\/(?:(tr|en)\/)?share\//;

export default async function proxy(request: NextRequest) {
  const share = request.nextUrl.pathname.match(SHARE_PAGE);
  if (share) {
    // Basit hız sınırı: IP başına dakikada 30 istek
    if (!allowShareRequest(request.headers)) {
      const messages = share[1] === "en" ? en : tr;
      return new Response(messages.SharePage.tooMany, {
        status: 429,
        headers: {
          "content-type": "text/plain; charset=utf-8",
          "retry-after": "60",
          "x-robots-tag": "noindex, nofollow",
        },
      });
    }
  }

  const response = handleI18nRouting(request);
  if (share) response.headers.set("x-robots-tag", "noindex, nofollow");

  // next-intl dil eklemek için yönlendirdiyse (ör. "/ideas" -> "/tr/ideas"),
  // oturum kontrolünü yönlendirilen yeni istekte yaparız
  if (response.status >= 300 && response.status < 400) {
    return response;
  }

  // Supabase oturumunu yenile ve giriş kontrolü yap
  return updateSession(request, response);
}

export const config = {
  // api, trpc, _next, _vercel ve nokta içeren (ör. favicon.ico) yollar hariç
  matcher: "/((?!api|trpc|_next|_vercel|.*\\..*).*)",
};
