import { toReportScreen, type ReportScreenData, type ReportScreenRow } from "./full-report";
import { summarize, type ReportRow, type ReportSummary } from "./report-content";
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
