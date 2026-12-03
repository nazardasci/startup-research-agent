import { getQuotaStatus } from "@/lib/ideas/jobs";
import { quotaView } from "@/lib/ideas/quota";
import { createRequestClient } from "@/lib/supabase/request";

// GET /api/quota: kullanıcının bugün kalan hakkı (mobil fikir girişi ve Ayarlar;
// web aynı bilgiyi IdeaFlow'da bu adresten, Ayarlar'da sunucuda okur).
// Oturum: çerez (web) ya da "Authorization: Bearer <token>" (mobil).
// Yanıt: QuotaView { scan, deep: { used, limit, remaining }, unlimited, systemBusy, resetsAt }
// Muaf kullanıcı listesi ve diğer kullanıcıların işleri yanıta girmez.

export async function GET(request: Request) {
  const { userId } = await createRequestClient(request);
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  try {
    const now = new Date();
    return Response.json(quotaView(await getQuotaStatus(userId, now), now), {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("[quota]", error instanceof Error ? error.message : String(error));
    return Response.json({ error: "failed" }, { status: 500 });
  }
}
