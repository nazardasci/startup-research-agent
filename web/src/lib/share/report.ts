import "server-only";
import { getReport, type FullReportRecord } from "@/lib/reports/full";
import type { ReportLocale } from "@/lib/reports/localize";
import { createAdminClient } from "@/lib/supabase/admin";
import { hashShareToken, isShareToken } from "@/lib/share/token";

// Paylaşım linkinden rapora (giriş yok): token biçimi kontrol edilir, özeti
// alınır ve report_shares'te geçerli (iptal edilmemiş, süresi dolmamış) satır
// aranır. Okuma service role ile, sadece doğrulamadan SONRA.
// Dönen kayıtta sahibin bilgisi yok: ownerId sadece sunucuda (PDF dosya yolu)
// kullanılır; ideaId boşaltılır.

export type ShareTarget = { reportId: string; ownerId: string };

/**
 * Geçerli linkin raporu ve sahibi; geçersizse null.
 * countView: sayfa açılışında görüntülenme sayısını artırır (atomik, RPC).
 */
export async function resolveShare(token: string, countView: boolean): Promise<ShareTarget | null> {
  if (!isShareToken(token)) return null;
  const tokenHash = hashShareToken(token);
  const admin = createAdminClient();
  if (countView) {
    const { data, error } = await admin.rpc("consume_report_share", { p_token_hash: tokenHash });
    if (error) throw new Error(`Paylaşım doğrulanamadı: ${error.message}`);
    const row = (data as { report_id: string; user_id: string }[] | null)?.[0];
    return row ? { reportId: row.report_id, ownerId: row.user_id } : null;
  }
  const { data, error } = await admin
    .from("report_shares")
    .select("report_id, user_id")
    .eq("token_hash", tokenHash)
    .is("revoked_at", null)
    .gt("expires_at", new Date().toISOString())
    .maybeSingle();
  if (error) throw new Error(`Paylaşım doğrulanamadı: ${error.message}`);
  return data ? { reportId: data.report_id, ownerId: data.user_id } : null;
}

export type SharedReport = { report: FullReportRecord; target: ShareTarget };

/** Paylaşılan detaylı rapor (arayüz dilinde); link ya da rapor geçersizse null */
export async function getSharedReport(
  token: string,
  locale: ReportLocale,
  countView: boolean,
): Promise<SharedReport | null> {
  const target = await resolveShare(token, countView);
  if (!target) return null;
  const lookup = await getReport(target.reportId, locale, { asAdmin: true });
  if (lookup.status !== "full") return null;
  return { report: { ...lookup.report, ideaId: "" }, target };
}
