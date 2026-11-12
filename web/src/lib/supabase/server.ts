import "server-only";
import { createServerClient } from "@supabase/ssr";
import { cookies } from "next/headers";
import { connection } from "next/server";

// Sunucuda (Server Component, Server Action, Route Handler) kullanılan istemci.
// Kullanıcının oturum çerezleriyle çalışır; veritabanı kuralları (RLS) geçerlidir.
// Her istekte yeniden oluşturun, global bir değişkende saklamayın.
export async function createClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!url || !publishableKey) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL veya NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY eksik (web/.env.local).",
    );
  }

  // Bu istemci kullanıcıya özel ve her istekte yeniden oluşturulur. Supabase
  // oturum token'ının süresini Date.now() ile kontrol ediyor (auth-js
  // __loadSession; getClaims() ve her sorgu bunu çağırır). Cache Components
  // açıkken bu, sayfa önceden oluşturulurken (prerender) çalışırsa
  // "unstable value Date.now()" hatası verir. connection(), buradan sonrasının
  // istek anında çalışmasını sağlar (Next.js 16 önerisi). Bu yüzden istemciyi
  // kullanan bileşenler <Suspense> içinde olmalı.
  await connection();
  const cookieStore = await cookies();

  return createServerClient(url, publishableKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options),
          );
        } catch {
          // Server Component içinden çağrıldıysa çerez yazılamaz.
          // Oturumu proxy'de yenilediğimizde bu durum sorun olmaz.
        }
      },
    },
  });
}
