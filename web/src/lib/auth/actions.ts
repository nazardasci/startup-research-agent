"use server";

import { headers } from "next/headers";
import { z } from "zod";
import { redirect } from "@/i18n/navigation";
import { localeOrDefault } from "@/lib/i18n/action-locale";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { inviteErrorKey } from "@/lib/orgs/invite-errors";
import { registerWithInvite } from "@/lib/orgs/invitations";
import { isOpenSignup } from "@/lib/orgs/policy";
import { clientKey, inviteLimiter } from "@/lib/orgs/rate-limit";
import { mapAuthError, mapSignUpError } from "@sra/shared";
import { signInSchema, signUpSchema } from "./schemas";

// Bu fonksiyonlar sunucuda çalışır; formlar doğrudan bunları çağırır.
// Hata durumunda metin değil, "Auth.errors" altındaki bir anahtar döndürürler.

export type AuthFormState = {
  error?: string; // formun genel hatası (ör. "invalidCredentials")
  fieldErrors?: Partial<Record<"name" | "email" | "password", string>>;
  checkEmail?: boolean; // kayıt başarılı, onay e-postası gönderildi
  values?: { name?: string; email?: string }; // hata sonrası form dolu kalsın
};

// Locale formdaki gizli alandan gelir (Server Action içinde getLocale kullanılamaz)
function readLocale(formData: FormData) {
  return localeOrDefault(formData.get("locale"));
}

function text(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value : "";
}

function firstErrors(error: z.ZodError): AuthFormState["fieldErrors"] {
  const { fieldErrors } = z.flattenError(error) as {
    fieldErrors: Record<string, string[] | undefined>;
  };
  return Object.fromEntries(
    Object.entries(fieldErrors).map(([field, messages]) => [field, messages?.[0]]),
  );
}

export async function signIn(
  _prev: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const locale = readLocale(formData);
  const values = { email: text(formData, "email") };

  const parsed = signInSchema.safeParse({
    email: text(formData, "email"),
    password: text(formData, "password"),
  });
  if (!parsed.success) {
    return { fieldErrors: firstErrors(parsed.error), values };
  }

  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    return { error: mapAuthError(error.code), values };
  }

  redirect({ href: "/ideas", locale });
  return {};
}

export async function signUp(
  _prev: AuthFormState,
  formData: FormData,
): Promise<AuthFormState> {
  const locale = readLocale(formData);
  const values = { name: text(formData, "name"), email: text(formData, "email") };

  const parsed = signUpSchema.safeParse({
    name: text(formData, "name"),
    email: text(formData, "email"),
    password: text(formData, "password"),
  });
  if (!parsed.success) {
    return { fieldErrors: firstErrors(parsed.error), values };
  }

  // Herkese açık kayıt KAPALIYSA (varsayılan; SRA_OPEN_SIGNUP=1 değil): sadece geçerli davet
  // linkiyle (/invite/<token>). Mobil ve doğrudan Supabase kaydını veritabanı kapatır (signup_gate).
  if (!isOpenSignup(process.env)) return signUpWithInvite(formData, parsed.data, locale, values);

  // Onay e-postasındaki bağlantı bu adrese döner
  const origin = (await headers()).get("origin");
  const emailRedirectTo = origin ? `${origin}/${locale}/auth/confirm` : undefined;

  const supabase = await createClient();
  const { data, error } = await supabase.auth.signUp({
    email: parsed.data.email,
    password: parsed.data.password,
    options: {
      emailRedirectTo,
      // Veritabanındaki trigger bunları profiles tablosuna yazar
      data: { name: parsed.data.name, locale },
    },
  });
  if (error) {
    const key = mapSignUpError(error);
    // SRA_OPEN_SIGNUP=1 ama veritabanında app_settings.open_signup false: ikisi birlikte açılmalı
    if (key === "signupClosed") console.error("[signup] SRA_OPEN_SIGNUP=1 ama app_settings.open_signup kapalı (docs/orgs.md)");
    return { error: key, values };
  }

  // E-posta onayı kapalıysa oturum hemen açılır
  if (data.session) {
    redirect({ href: "/ideas", locale });
  }

  // Onay açıksa: kullanıcı e-postasındaki bağlantıya tıklamalı
  return { checkEmail: true, values: { email: parsed.data.email } };
}

/** Davetle kayıt: token + davetteki e-posta; hesap açılınca oturum açılır */
async function signUpWithInvite(
  formData: FormData,
  data: { name: string; email: string; password: string },
  locale: string,
  values: AuthFormState["values"],
): Promise<AuthFormState> {
  const token = text(formData, "invite");
  if (!token) return { error: "signupClosed", values };
  if (!inviteLimiter(clientKey(await headers()))) return { error: "rateLimited", values };
  let result: Awaited<ReturnType<typeof registerWithInvite>>;
  try {
    result = await registerWithInvite(createAdminClient(), { token, ...data, locale });
  } catch (error) {
    console.error("[invite] kayıt başarısız:", error instanceof Error ? error.message : String(error));
    return { error: "unknown", values };
  }
  if (!result.ok) return { error: inviteErrorKey(result.error), values };
  const supabase = await createClient();
  const { error } = await supabase.auth.signInWithPassword({ email: data.email, password: data.password });
  if (error) return { error: mapAuthError(error.code), values };
  redirect({ href: "/ideas", locale });
  return {};
}

export async function signOut(formData: FormData): Promise<void> {
  const locale = readLocale(formData);
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect({ href: "/login", locale });
}
