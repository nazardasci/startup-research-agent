import createMiddleware from "next-intl/middleware";
import type { NextRequest } from "next/server";
import { routing } from "./i18n/routing";
import { updateSession } from "./lib/supabase/proxy";

// Dil yönlendirmesi: "/" gibi dil içermeyen adresleri "/tr" veya "/en"e yönlendirir
const handleI18nRouting = createMiddleware(routing);

export default async function proxy(request: NextRequest) {
  const response = handleI18nRouting(request);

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
