import "server-only";
import { createClient } from "@supabase/supabase-js";

// Secret key ile çalışan YÖNETİCİ istemcisi. Veritabanı kurallarını (RLS) atlar.
// - Sadece sunucu kodunda kullanın; "server-only" sayesinde tarayıcı koduna
//   eklenirse build hata verir.
// - Kullanıcının kendi izniyle yapamadığı işler için, sadece oturum ve yetki
//   kontrolünden SONRA kullanın (ör. /api/ideas'ta jobs kaydı). Kullanıcıdan
//   gelen veriyi doğrulamadan buraya vermeyin.
export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const secretKey = process.env.SUPABASE_SECRET_KEY;

  if (!url || !secretKey) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL veya SUPABASE_SECRET_KEY eksik (web/.env.local).",
    );
  }

  return createClient(url, secretKey, {
    auth: {
      // Sunucuda kullanıcı oturumu tutmuyoruz
      persistSession: false,
      autoRefreshToken: false,
      detectSessionInUrl: false,
    },
  });
}
