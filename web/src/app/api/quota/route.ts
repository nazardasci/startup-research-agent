import { getQuotaStatus } from "@/lib/ideas/jobs";
import { quotaView } from "@/lib/ideas/quota";
import { membershipOf, orgQuotaView } from "@/lib/orgs/server";
import { createRequestClient } from "@/lib/supabase/request";

// GET /api/quota: kullanıcının bugün kalan hakkı (mobil fikir girişi ve Ayarlar;
// web aynı bilgiyi IdeaFlow'da bu adresten, Ayarlar'da sunucuda okur).
// Oturum: çerez (web) ya da "Authorization: Bearer <token>" (mobil).
// Yanıt: QuotaView { scan, deep: { used, limit, remaining }, unlimited, systemBusy, resetsAt }
//   + kurum üyesinde org: OrgRemaining { orgName, scan, deep, doc, budget, resetsAt } (lib/orgs/org-quota.ts)
// Muaf kullanıcı listesi ve diğer kullanıcıların işleri yanıta girmez.

export async function GET(request: Request) {
  const { userId } = await createRequestClient(request);
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });
  try {
    const now = new Date();
    // Kurum üyesi: org alanı (kurumun bu ay kalan hakları; kişisel günlük kotanın yerine geçer)
    const [status, org] = await Promise.all([getQuotaStatus(userId, now), membershipOf(userId).then((m) => orgQuotaView(m, now))]);
    return Response.json({ ...quotaView(status, now), ...(org ? { org } : {}) }, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    console.error("[quota]", error instanceof Error ? error.message : String(error));
    return Response.json({ error: "failed" }, { status: 500 });
  }
}
