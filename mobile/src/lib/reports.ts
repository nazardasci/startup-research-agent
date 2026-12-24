import { toReportScreen, type ReportScreenData, type ReportScreenRow } from "./full-report";
import { summarize, type ReportRow, type ReportSummary } from "./report-content";
import { supabase } from "./supabase";
import type { Locale } from "./translate";
import type { AgentName } from "@sra/shared";

/** Ajan başına bulgu sayısı (rapor ekranındaki ajan satırları); çıktı yoksa null */
export type FindingCounts = Partial<Record<AgentName, number | null>>;

// RLS sayesinde sadece kullanıcının kendi raporları gelir. Hata olursa fırlatır
// (ekran bunu kullanıcıya söyler, boş liste gibi davranmaz).
const OWN_LIST_COLUMNS =
  "id, kind, score, created_at, translations, idea_versions!inner ( idea_id, ideas!inner ( title, user_id ) )";

export async function fetchReports(locale: Locale, limit = 50): Promise<ReportSummary[]> {
  // Sadece kendi raporları (kurum üyesi kurumun raporlarını da OKUYABİLİR; listede yok)
  const { data: session } = await supabase.auth.getSession();
  const userId = session.session?.user.id;
  if (!userId) return [];
  const { data, error } = await supabase
    .from("reports")
    .select(OWN_LIST_COLUMNS)
    .eq("idea_versions.ideas.user_id", userId)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  // Veritabanı tipleri üretilmedi (web ile aynı); satır biçimi elle belirtiliyor
  return (data as unknown as ReportRow[]).map((row) => summarize(row, locale));
}

/** Rapor ekranı: detaylı rapor (tam içerik) ya da ön rapor. Yoksa / okunamıyorsa null. */
export async function fetchReportScreen(id: string, locale: Locale): Promise<ReportScreenData | null> {
  const { data, error } = await supabase
    .from("reports")
    .select("id, job_id, kind, score, content, translations, created_at, idea_versions ( idea_id, ideas ( title ) )")
    .eq("id", id)
    .maybeSingle();
  // Geçersiz id (uuid değil): rapor yok
  if (error?.code === "22P02") return null;
  if (error) throw error;
  return data ? toReportScreen(data as unknown as ReportScreenRow, locale) : null;
}

/** Bir işin ajan bulgu sayıları (RLS: sadece kendi işleri). Okunamazsa boş: satırlar "Bulgu yok" der. */
export async function fetchFindingCounts(jobId: string): Promise<FindingCounts> {
  const { data, error } = await supabase.from("agent_runs").select("agent, output").eq("job_id", jobId);
  if (error || !data) return {};
  const counts: FindingCounts = {};
  for (const row of data as { agent: AgentName; output: { findings?: unknown[] } | null }[]) {
    counts[row.agent] = Array.isArray(row.output?.findings) ? row.output.findings.length : null;
  }
  return counts;
}
