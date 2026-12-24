import "server-only";
import { getLocale } from "next-intl/server";
import { cachedTexts, type ReportLocale } from "@/lib/reports/localize";
import { getCurrentUser } from "@/lib/auth/user";
import { createClient } from "@/lib/supabase/server";

export type ReportSummary = {
  id: string;
  kind: "preliminary" | "full";
  score: number | null;
  createdAt: string;
  ideaTitle: string | null;
  ideaId: string | null;
};

type Row = {
  id: string;
  kind: "preliminary" | "full";
  score: number | string | null;
  created_at: string;
  translations: unknown;
  // reports -> idea_versions -> ideas (tekil ilişki; supabase-js nesne döndürür)
  idea_versions: { idea_id: string; ideas: { title: string } | null } | null;
};

/**
 * Kullanıcının en son raporları. RLS sayesinde sadece kendi raporları gelir.
 * Hata olursa { error: true } döner (sayfa bunu kullanıcıya söyler, boş liste gibi davranmaz).
 */
export async function getRecentReports(
  limit = 5,
): Promise<{ reports: ReportSummary[]; error: boolean }> {
  const supabase = await createClient();
  const user = await getCurrentUser();
  if (!user) return { reports: [], error: true };
  // Sadece kendi raporları (kurum üyesi kurumun raporlarını da OKUYABİLİR; listede yok)
  const { data, error } = await supabase
    .from("reports")
    .select("id, kind, score, created_at, translations, idea_versions!inner ( idea_id, ideas!inner ( title, user_id ) )")
    .eq("idea_versions.ideas.user_id", user.id)
    .order("created_at", { ascending: false })
    .limit(limit);

  if (error || !data) return { reports: [], error: true };

  // Veritabanı tipleri henüz üretilmedi (supabase gen types); satır biçimini elle belirtiyoruz
  const rows = data as unknown as Row[];
  const locale = (await getLocale()) as ReportLocale;
  const titleOf = (row: Row) => {
    const title = row.idea_versions?.ideas?.title ?? null;
    return title === null ? null : (cachedTexts(row.translations, locale)?.[title] ?? title);
  };
  return {
    reports: rows.map((row) => ({
      id: row.id,
      kind: row.kind,
      // numeric sütun; tipini garanti etmek için sayıya çeviriyoruz
      score: row.score === null ? null : Number(row.score),
      createdAt: row.created_at,
      ideaTitle: titleOf(row),
      ideaId: row.idea_versions?.idea_id ?? null,
    })),
    error: false,
  };
}
