import type { EmailOtpType } from "@supabase/supabase-js";
import { hasLocale } from "next-intl";
import { NextResponse, type NextRequest } from "next/server";
import { routing } from "@/i18n/routing";
import { createClient } from "@/lib/supabase/server";

// Kayıt onay e-postasındaki bağlantı buraya gelir.
// Supabase iki biçimden birini gönderir:
//   ?code=...                 (PKCE akışı; kayıt aynı tarayıcıda yapıldıysa)
//   ?token_hash=...&type=...  (e-posta şablonu bu biçime ayarlandıysa)
// Doğrulama başarılıysa oturum açılır ve kullanıcı /ideas'a gider.
export async function GET(
  request: NextRequest,
  { params }: RouteContext<"/[locale]/auth/confirm">,
) {
  const { locale: rawLocale } = await params;
  const locale = hasLocale(routing.locales, rawLocale) ? rawLocale : routing.defaultLocale;

  const { searchParams } = request.nextUrl;
  const code = searchParams.get("code");
  const tokenHash = searchParams.get("token_hash");
  const type = searchParams.get("type") as EmailOtpType | null;

  const supabase = await createClient();
  let ok = false;

  if (code) {
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    ok = !error;
  } else if (tokenHash && type) {
    const { error } = await supabase.auth.verifyOtp({ token_hash: tokenHash, type });
    ok = !error;
  }

  const target = ok ? `/${locale}/ideas` : `/${locale}/auth/error`;
  return NextResponse.redirect(new URL(target, request.url));
}
