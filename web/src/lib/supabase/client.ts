import { createBrowserClient } from "@supabase/ssr";

// Tarayıcıda (Client Component içinde) kullanılan Supabase istemcisi.
// Sadece herkese açık değerleri kullanır: URL ve publishable key.
export function createClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;

  if (!url || !publishableKey) {
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL veya NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY eksik (web/.env.local).",
    );
  }

  return createBrowserClient(url, publishableKey);
}
