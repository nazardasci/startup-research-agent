import { z } from "zod";

// Giriş ve kayıt formlarının doğrulaması (web ve mobil aynı kuralları kullanır).
// Hata mesajları "Auth.errors" altındaki çeviri anahtarlarıdır (web/messages/*.json);
// metni form ekranı kullanıcının diline çevirir.

const email = z
  .string()
  .trim()
  .toLowerCase()
  .pipe(z.email({ error: "invalidEmail" }));

export const signInSchema = z.object({
  email,
  password: z.string().min(1, { error: "passwordRequired" }),
});

export const signUpSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, { error: "nameRequired" })
    .max(100, { error: "nameTooLong" }),
  email,
  // Supabase şifreleri en fazla 72 karakter kullanır
  password: z
    .string()
    .min(8, { error: "passwordTooShort" })
    .max(72, { error: "passwordTooLong" }),
});

/** Supabase hata kodları -> "Auth.errors" çeviri anahtarları */
export function mapAuthError(code: string | undefined): string {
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
