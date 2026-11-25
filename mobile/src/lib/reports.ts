import { detail, summarize, type ReportDetail, type ReportRow, type ReportSummary } from "./report-content";
import { supabase } from "./supabase";
import type { Locale } from "./translate";

// RLS sayesinde sadece kullanıcının kendi raporları gelir. Hata olursa fırlatır
// (ekran bunu kullanıcıya söyler, boş liste gibi davranmaz).
const LIST_COLUMNS = "id, kind, score, created_at, translations, idea_versions ( idea_id, ideas ( title ) )";

export async function fetchReports(locale: Locale, limit = 50): Promise<ReportSummary[]> {
  const { data, error } = await supabase
    .from("reports")
    .select(LIST_COLUMNS)
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw error;
  // Veritabanı tipleri üretilmedi (web ile aynı); satır biçimi elle belirtiliyor
  return (data as unknown as ReportRow[]).map((row) => summarize(row, locale));
}

export async function fetchReport(id: string, locale: Locale): Promise<ReportDetail | null> {
  const { data, error } = await supabase
    .from("reports")
    .select(`${LIST_COLUMNS}, content`)
    .eq("id", id)
    .maybeSingle();
  // Geçersiz id (uuid değil): rapor yok
  if (error?.code === "22P02") return null;
  if (error) throw error;
  return data ? detail(data as unknown as ReportRow, locale) : null;
}
