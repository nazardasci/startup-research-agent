import "server-only";
import { cache } from "react";
import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";

// Oturumdaki kullanıcıyı okuyan tek yer ("Data Access Layer").
// Sayfalar ve Server Action'lar kullanıcıyı buradan alır.

export type CurrentUser = {
  id: string;
  email: string | null;
};

/**
 * Giriş yapan kullanıcıyı döndürür, yoksa null.
 * React cache(): aynı istek içinde birden fazla çağrılsa da bir kez çalışır.
 * Çerez okuduğu için bunu çağıran bileşen <Suspense> içinde olmalı.
 */
export const getCurrentUser = cache(async (): Promise<CurrentUser | null> => {
  // createClient() içinde connection() çağrılıyor: oturum her istekte okunur
  const supabase = await createClient();
  const { data, error } = await supabase.auth.getClaims();
  if (error || !data?.claims) return null;

  return {
    id: data.claims.sub,
    email: typeof data.claims.email === "string" ? data.claims.email : null,
  };
});

/** Giriş yapan kullanıcıyı döndürür; yoksa /login'e yönlendirir. */
export async function requireUser(): Promise<CurrentUser> {
  const user = await getCurrentUser();
  if (!user) {
    // redirect() hata fırlatarak sayfayı keser; "return" sadece TypeScript için
    return redirect({ href: "/login", locale: await getLocale() });
  }
  return user;
}
