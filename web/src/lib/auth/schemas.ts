import { z } from "zod";

// Giriş ve kayıt formlarının doğrulaması.
// Hata mesajları, messages/*.json içindeki "Auth.errors" anahtarlarıdır;
// metni form bileşeni kullanıcının diline çevirir.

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
