"use server";

import { describeError } from "@sra/agents";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getCurrentUser } from "@/lib/auth/user";
import { redirect } from "@/i18n/navigation";
import { createClient } from "@/lib/supabase/server";
import { fetchShareLinks, revokeShare, updateProfile, type ProfileUpdate, type ShareLinkItem } from "./queries";

// Ayarlar sayfasının Server Action'ları (web, çerez oturumu). Mobil aynı
// işleri kendi oturumuyla doğrudan Supabase'e yapar (RLS aynı). Hesap silme,
// şifre ve veri indirme API route'larında (app/api/account/*): mobil de kullanır.

type ActionError = { status: "error"; error: "unauthorized" | "invalidInput" | "failed" };

export async function saveProfile(update: ProfileUpdate): Promise<{ status: "ok" } | ActionError> {
  const user = await getCurrentUser();
  if (!user) return { status: "error", error: "unauthorized" };
  try {
    const ok = await updateProfile(await createClient(), user.id, update);
    if (!ok) return { status: "error", error: "invalidInput" };
    // Menüdeki ad ve karşılama mesajı yenilensin
    revalidatePath("/", "layout");
    return { status: "ok" };
  } catch (error) {
    console.error("[settings] profile failed:", JSON.stringify(describeError(error)));
    return { status: "error", error: "failed" };
  }
}

export async function revokeMyShare(shareId: string, locale: "tr" | "en"): Promise<{ status: "ok"; links: ShareLinkItem[] } | ActionError> {
  const user = await getCurrentUser();
  if (!user) return { status: "error", error: "unauthorized" };
  if (!z.uuid().safeParse(shareId).success) return { status: "error", error: "invalidInput" };
  try {
    const supabase = await createClient();
    await revokeShare(supabase, shareId);
    return { status: "ok", links: await fetchShareLinks(supabase, locale) };
  } catch (error) {
    console.error("[settings] revoke failed:", JSON.stringify(describeError(error)));
    return { status: "error", error: "failed" };
  }
}

/** Tüm cihazlardan çıkış: bu kullanıcının bütün oturumları (refresh token'ları) kapanır */
// Locale parametreyle gelir (Server Action içinde getLocale kullanılamaz)
export async function signOutEverywhere(locale: "tr" | "en"): Promise<void> {
  if (locale !== "tr" && locale !== "en") locale = "tr";
  const supabase = await createClient();
  await supabase.auth.signOut({ scope: "global" });
  redirect({ href: "/login", locale });
}
