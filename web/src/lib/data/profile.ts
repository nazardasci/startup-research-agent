import "server-only";
import { cache } from "react";
import { getCurrentUser } from "@/lib/auth/user";
import { createClient } from "@/lib/supabase/server";

export type Profile = {
  name: string | null;
  email: string | null;
};

/**
 * Giriş yapan kullanıcının profili (ad + e-posta). Giriş yoksa null.
 * RLS sayesinde sadece kendi satırı okunabilir. Çerez okuduğu için
 * çağıran bileşen <Suspense> içinde olmalı.
 */
export const getProfile = cache(async (): Promise<Profile | null> => {
  const user = await getCurrentUser();
  if (!user) return null;

  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("name").eq("id", user.id).maybeSingle();

  return { name: data?.name ?? null, email: user.email };
});
