import { describeError } from "@sra/agents";
import { adminAccountStore } from "@/lib/account/admin-store";
import { confirmsEmail, deleteAccount } from "@/lib/account/delete-account";
import { createRequestClient } from "@/lib/supabase/request";

// POST /api/account/delete  { confirmEmail }: hesabı kalıcı olarak siler.
//   - Oturum zorunlu: çerez (web) ya da "Authorization: Bearer" (mobil).
//   - İkinci onay: kullanıcı kendi e-postasını yazar; token'daki e-postayla aynı olmalı.
//   - Silinecek kullanıcı SADECE doğrulanmış oturumdan gelir (gövdede id yok).
//   - Silme service role ile: Storage'daki PDF'ler, sonra auth.users satırı
//     (tüm tablolar ve paylaşım linkleri cascade ile). Geri alınamaz.

export async function POST(request: Request) {
  const { supabase, userId, email, via } = await createRequestClient(request);
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });

  const body = (await request.json().catch(() => null)) as { confirmEmail?: unknown } | null;
  if (!confirmsEmail(body?.confirmEmail, email)) return Response.json({ error: "emailMismatch" }, { status: 400 });

  try {
    await deleteAccount(adminAccountStore(), userId);
  } catch (error) {
    console.error("[account] delete failed:", JSON.stringify(describeError(error)));
    return Response.json({ error: "failed" }, { status: 500 });
  }
  // Web: oturum çerezlerini temizle (kullanıcı artık yok; hata önemsiz)
  if (via === "cookie") await supabase.auth.signOut({ scope: "local" }).catch(() => {});
  return Response.json({ ok: true });
}
