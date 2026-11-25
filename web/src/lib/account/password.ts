import { passwordChangeSchema } from "@sra/shared";

// Şifre değiştirme (saf çekirdek; test edilir). Mevcut şifre ile yeniden
// doğrulama: önce oturum saklamayan ayrı bir istemciyle e-posta + mevcut
// şifreyle giriş yapılır; giriş bu kullanıcıya aitse aynı geçici oturumla
// yeni şifre yazılır (Supabase updateUser, current_password ile), sonra
// geçici oturum kapatılır. Mevcut şifre yanlışsa şifre değişmez.
// Hata kodları SettingsPage.errors.* çeviri anahtarlarıdır.

export type PasswordError =
  | "invalidInput"
  | "passwordRequired"
  | "passwordTooShort"
  | "passwordTooLong"
  | "samePassword"
  | "wrongPassword"
  | "weakPassword"
  | "rateLimited"
  | "failed";

export type PasswordPort = {
  /** Geçici oturumla giriş; dönen kullanıcı id'si ya da Supabase hata kodu */
  signIn(email: string, password: string): Promise<{ userId: string } | { code: string | undefined }>;
  updatePassword(newPassword: string, currentPassword: string): Promise<{ code: string | undefined } | null>;
  /** Geçici oturumu kapatır (hata yutulur) */
  endTemporarySession(): Promise<void>;
};

const RATE = ["over_request_rate_limit", "over_email_send_rate_limit"];

export async function changePassword(
  port: PasswordPort,
  user: { id: string; email: string | null },
  body: unknown,
): Promise<{ ok: true } | { ok: false; error: PasswordError }> {
  const parsed = passwordChangeSchema.safeParse(body);
  if (!parsed.success) {
    const code = parsed.error.issues[0]?.message;
    const known: PasswordError[] = ["passwordRequired", "passwordTooShort", "passwordTooLong", "samePassword"];
    return { ok: false, error: known.find((k) => k === code) ?? "invalidInput" };
  }
  if (!user.email) return { ok: false, error: "failed" };
  const { currentPassword, newPassword } = parsed.data;

  const signedIn = await port.signIn(user.email, currentPassword);
  if (!("userId" in signedIn)) {
    if (RATE.includes(signedIn.code ?? "")) return { ok: false, error: "rateLimited" };
    return { ok: false, error: signedIn.code === "invalid_credentials" ? "wrongPassword" : "failed" };
  }
  try {
    // Başka bir hesabın oturumuyla şifre yazılmaz
    if (signedIn.userId !== user.id) return { ok: false, error: "failed" };
    const failure = await port.updatePassword(newPassword, currentPassword);
    if (!failure) return { ok: true };
    if (failure.code === "same_password") return { ok: false, error: "samePassword" };
    if (failure.code === "weak_password") return { ok: false, error: "weakPassword" };
    if (RATE.includes(failure.code ?? "")) return { ok: false, error: "rateLimited" };
    return { ok: false, error: "failed" };
  } finally {
    await port.endTemporarySession();
  }
}
