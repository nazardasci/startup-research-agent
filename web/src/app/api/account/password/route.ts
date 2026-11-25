import { describeError } from "@sra/agents";
import { changePassword, type PasswordPort } from "@/lib/account/password";
import { createRequestClient, createStatelessClient } from "@/lib/supabase/request";

// POST /api/account/password  { currentPassword, newPassword }
// Oturum: çerez (web) ya da "Authorization: Bearer" (mobil). Mevcut şifre ayrı,
// oturum saklamayan bir istemciyle yeniden doğrulanır (lib/account/password.ts).
// Şifreler loglanmaz. Yanıt: { ok: true } ya da { error } (SettingsPage.errors.*).

const STATUS: Record<string, number> = { wrongPassword: 403, rateLimited: 429, failed: 500 };

export async function POST(request: Request) {
  const { userId, email } = await createRequestClient(request);
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });

  const temp = createStatelessClient();
  const port: PasswordPort = {
    async signIn(address, password) {
      const { data, error } = await temp.auth.signInWithPassword({ email: address, password });
      return error || !data.user ? { code: error?.code } : { userId: data.user.id };
    },
    async updatePassword(newPassword, currentPassword) {
      // current_password: projede "güncel şifreyi iste" ayarı açıksa Supabase de kontrol eder
      const { error } = await temp.auth.updateUser({ password: newPassword, current_password: currentPassword });
      return error ? { code: error.code } : null;
    },
    async endTemporarySession() {
      await temp.auth.signOut({ scope: "local" }).catch(() => {});
    },
  };

  try {
    const result = await changePassword(port, { id: userId, email }, await request.json().catch(() => null));
    if (result.ok) return Response.json({ ok: true });
    return Response.json({ error: result.error }, { status: STATUS[result.error] ?? 400 });
  } catch (error) {
    console.error("[account] password failed:", JSON.stringify(describeError(error)));
    return Response.json({ error: "failed" }, { status: 500 });
  }
}
