"use server";

import { headers } from "next/headers";
import { hasLocale } from "next-intl";
import { z } from "zod";
import { redirect } from "@/i18n/navigation";
import { routing } from "@/i18n/routing";
import { createClient } from "@/lib/supabase/server";
import { signInSchema, signUpSchema } from "./schemas";

// Bu fonksiyonlar sunucuda çalışır; formlar doğrudan bunları çağırır.
// Hata durumunda metin değil, "Auth.errors" altındaki bir anahtar döndürürler.

export type AuthFormState = {
  error?: string; // formun genel hatası (ör. "invalidCredentials")
  fieldErrors?: Partial<Record<"name" | "email" | "password", string>>;
  checkEmail?: boolean; // kayıt başarılı, onay e-postası gönderildi
  values?: { name?: string; email?: string }; // hata sonrası form dolu kalsın
};

function readLocale(formData: FormData) {
  const value = formData.get("locale");
  return hasLocale(routing.locales, value) ? value : routing.defaultLocale;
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

// Supabase hata kodlarını çeviri anahtarlarına eşle
function mapAuthError(code: string | undefined): string {
  switch (code) {
    case "invalid_credentials":
      return "invalidCredentials";
    case "email_not_confirmed":
      return "emailNotConfirmed";
    case "user_already_exists":
    case "email_exists":
      return "userExists";
    case "weak_password":
      return "weakPassword";
    case "over_email_send_rate_limit":
    case "over_request_rate_limit":
      return "rateLimited";
    default:
      return "unknown";
  }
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
    return { error: mapAuthError(error.code), values };
  }

  // E-posta onayı kapalıysa oturum hemen açılır
  if (data.session) {
    redirect({ href: "/ideas", locale });
  }

  // Onay açıksa: kullanıcı e-postasındaki bağlantıya tıklamalı
  return { checkEmail: true, values: { email: parsed.data.email } };
}

export async function signOut(formData: FormData): Promise<void> {
  const locale = readLocale(formData);
  const supabase = await createClient();
  await supabase.auth.signOut();
  redirect({ href: "/login", locale });
}
