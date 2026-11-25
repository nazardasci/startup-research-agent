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

export type RequestAuth = { supabase: SupabaseClient; userId: string | null };

export async function createRequestClient(request: Request): Promise<RequestAuth> {
  const token = bearerToken(request.headers.get("authorization"));
  if (!token) {
    const supabase = await createCookieClient();
    const { data } = await supabase.auth.getClaims();
    return { supabase, userId: data?.claims?.sub ?? null };
  }

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !publishableKey) {
    throw new Error("NEXT_PUBLIC_SUPABASE_URL veya NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY eksik (web/.env.local).");
  }
  const supabase = createSupabaseClient(url, publishableKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
  });
  const { data, error } = await supabase.auth.getClaims(token);
  return { supabase, userId: error ? null : (data?.claims?.sub ?? null) };
}
