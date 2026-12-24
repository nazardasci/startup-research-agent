"use server";

import { headers } from "next/headers";
import { redirect } from "@/i18n/navigation";
import { getCurrentUser } from "@/lib/auth/user";
import { localeOrDefault } from "@/lib/i18n/action-locale";
import { createAdminClient } from "@/lib/supabase/admin";
import { inviteErrorKey } from "./invite-errors";
import { joinWithInvite } from "./invitations";
import { clientKey, inviteLimiter } from "./rate-limit";

// Giriş yapmış mevcut hesabın daveti kabul etmesi (e-posta davettekiyle aynı olmalı).
// Hata: Auth.errors.* anahtarı.

export type JoinState = { error?: string };

export async function joinOrganization(_prev: JoinState, formData: FormData): Promise<JoinState> {
  const locale = localeOrDefault(formData.get("locale"));
  const token = formData.get("invite");
  const user = await getCurrentUser();
  if (!user || typeof token !== "string") return { error: "inviteInvalid" };
  if (!inviteLimiter(clientKey(await headers()))) return { error: "rateLimited" };
  let result: Awaited<ReturnType<typeof joinWithInvite>>;
  try {
    result = await joinWithInvite(createAdminClient(), token, user);
  } catch (error) {
    console.error("[invite] katılım başarısız:", error instanceof Error ? error.message : String(error));
    return { error: "unknown" };
  }
  if (!result.ok) return { error: inviteErrorKey(result.error) };
  redirect({ href: "/batches", locale });
  return {};
}
