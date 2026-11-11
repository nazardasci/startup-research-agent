import createMiddleware from "next-intl/middleware";
import { routing } from "./i18n/routing";

// "/" gibi dil içermeyen adresleri "/tr" veya "/en"e yönlendirir
export default createMiddleware(routing);

export const config = {
  // api, trpc, _next, _vercel ve nokta içeren (ör. favicon.ico) yollar hariç
  matcher: "/((?!api|trpc|_next|_vercel|.*\\..*).*)",
};
