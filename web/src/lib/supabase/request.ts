import "server-only";
import { createClient as createSupabaseClient, type SupabaseClient } from "@supabase/supabase-js";
import { bearerToken } from "@/lib/supabase/bearer";
import { createClient as createCookieClient } from "@/lib/supabase/server";

// Route Handler'lar için istemci + kullanıcı. İki giriş yolu:
//   1. Web: oturum çerezleri (createClient, değişmedi).
//   2. Mobil uygulama: "Authorization: Bearer <Supabase access token>".
//      Token Supabase'in imza anahtarlarıyla doğrulanır (getClaims), istemci
//      bu token'la çalışır; RLS kullanıcı adına geçerli olur. Publishable key
//      kullanılır, secret key değil.

export type RequestAuth = {
  supabase: SupabaseClient;
  userId: string | null;
  /** Doğrulanmış token'daki e-posta (claims.email) */
  email: string | null;
  /** cookie: web oturumu; bearer: mobil uygulama */
  via: "cookie" | "bearer";
};

const emailOf = (claims: Record<string, unknown> | undefined) => (typeof claims?.email === "string" ? claims.email : null);

export async function createRequestClient(request: Request): Promise<RequestAuth> {
  const token = bearerToken(request.headers.get("authorization"));
  if (!token) {
    const supabase = await createCookieClient();
    const { data } = await supabase.auth.getClaims();
    return { supabase, userId: data?.claims?.sub ?? null, email: emailOf(data?.claims), via: "cookie" };
  }

  const supabase = createStatelessClient({ Authorization: `Bearer ${token}` });
  const { data, error } = await supabase.auth.getClaims(token);
  if (error || !data?.claims) return { supabase, userId: null, email: null, via: "bearer" };
  return { supabase, userId: data.claims.sub ?? null, email: emailOf(data.claims), via: "bearer" };
}

/**
 * Oturum saklamayan publishable key istemcisi (secret key değil). headers
 * verilirse her isteğe eklenir (ör. mobilin Bearer token'ı). Şifre değiştirmede
 * mevcut şifreyi doğrulamak için geçici oturum da bununla açılır.
 */
export function createStatelessClient(headers?: Record<string, string>): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !publishableKey) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL veya NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY eksik (web/.env.local).");
  }
  return createSupabaseClient(url, publishableKey, {
    ...(headers ? { global: { headers } } : {}),
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
}
