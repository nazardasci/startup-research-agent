import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { cachedTexts, type ReportLocale } from "../reports/localize.ts";

// Ayarlar sayfasının veri katmanı. Web (sunucu, çerez istemcisi) ve mobil
// (publishable key + kullanıcının oturumu) aynı dosyayı kullanır; sorgular
// kullanıcının kendi istemcisiyle çalışır, RLS sadece kendi satırlarını verir.
// React ve "server-only" yok: mobil de doğrudan içe aktarır.

/** Profildeki dil tercihleri: web arayüzü tr/en (es/ru sadece mobilde, iş bazında) */
export type ProfileLanguage = "tr" | "en";

export type AccountProfile = {
  name: string | null;
  uiLanguage: ProfileLanguage;
  reportLanguage: ProfileLanguage;
  createdAt: string;
};

export type AccountOverview = {
  profile: AccountProfile;
  ideaCount: number;
  reportCount: number;
};

export type ShareLinkItem = {
  id: string;
  reportId: string;
  title: string;
  createdAt: string;
  expiresAt: string;
  viewCount: number;
};

const locale = (value: unknown): ProfileLanguage => (value === "en" ? "en" : "tr");

function fail(error: { message: string } | null, what: string) {
  if (error) throw new Error(`${what}: ${error.message}`);
}

export async function fetchAccountOverview(supabase: SupabaseClient, userId: string): Promise<AccountOverview> {
  // Günlük kalan hak burada değil: limitler sunucu env'inde (web: getQuotaStatus, mobil: GET /api/quota)
  const [profile, ideas, reports] = await Promise.all([
    supabase.from("profiles").select("name, ui_language, report_language, created_at").eq("id", userId).single(),
    // Sadece kendi kayıtları (kurum üyesi kurumun kayıtlarını da OKUYABİLİR; sayıma girmez)
    supabase.from("ideas").select("id", { count: "exact", head: true }).eq("user_id", userId),
    supabase
      .from("reports")
      .select("id, idea_versions!inner ( ideas!inner ( user_id ) )", { count: "exact", head: true })
      .eq("idea_versions.ideas.user_id", userId),
  ]);
  fail(profile.error, "Profil okunamadı");
  fail(ideas.error, "Fikirler sayılamadı");
  fail(reports.error, "Raporlar sayılamadı");
  const row = profile.data as { name: string | null; ui_language: string; report_language: string; created_at: string };
  return {
    profile: {
      name: row.name,
      uiLanguage: locale(row.ui_language),
      reportLanguage: locale(row.report_language),
      createdAt: row.created_at,
    },
    ideaCount: ideas.count ?? 0,
    reportCount: reports.count ?? 0,
  };
}

type ShareRow = {
  id: string;
  report_id: string;
  created_at: string;
  expires_at: string;
  view_count: number;
  reports: { translations: unknown; idea_versions: { ideas: { title: string } | null } | null } | null;
};

/** Aktif (iptal edilmemiş, süresi dolmamış) paylaşım linkleri, yeniden eskiye; rapor adı arayüz dilinde */
export async function fetchShareLinks(supabase: SupabaseClient, uiLocale: ReportLocale, now = new Date()): Promise<ShareLinkItem[]> {
  const { data, error } = await supabase
    .from("report_shares")
    .select("id, report_id, created_at, expires_at, view_count, reports ( translations, idea_versions ( ideas ( title ) ) )")
    .is("revoked_at", null)
    .gt("expires_at", now.toISOString())
    .order("created_at", { ascending: false })
    .limit(100);
  fail(error, "Paylaşımlar okunamadı");
  return ((data ?? []) as unknown as ShareRow[]).map((row) => {
    const original = row.reports?.idea_versions?.ideas?.title ?? "";
    const texts = cachedTexts(row.reports?.translations, uiLocale) ?? {};
    return {
      id: row.id,
      reportId: row.report_id,
      title: texts[original] ?? original,
      createdAt: row.created_at,
      expiresAt: row.expires_at,
      viewCount: row.view_count,
    };
  });
}

/** Linki iptal eder (RLS: sadece kendi linki, bir kez). İptal edilecek satır yoksa false. */
export async function revokeShare(supabase: SupabaseClient, shareId: string): Promise<boolean> {
  const { data, error } = await supabase
    .from("report_shares")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", shareId)
    .is("revoked_at", null)
    .select("id");
  fail(error, "Paylaşım iptal edilemedi");
  return (data ?? []).length > 0;
}

export const ProfileUpdateSchema = z
  .object({
    name: z
      .string()
      .trim()
      .max(80)
      .transform((value) => value || null)
      .optional(),
    ui_language: z.enum(["tr", "en"]).optional(),
    report_language: z.enum(["tr", "en"]).optional(),
  })
  .refine((value) => Object.keys(value).length > 0, "Boş güncelleme");

export type ProfileUpdate = z.input<typeof ProfileUpdateSchema>;

/** Profil güncelleme (RLS + sütun izni: sadece name, ui_language, report_language) */
export async function updateProfile(supabase: SupabaseClient, userId: string, update: ProfileUpdate): Promise<boolean> {
  const parsed = ProfileUpdateSchema.safeParse(update);
  if (!parsed.success) return false;
  const { error } = await supabase.from("profiles").update(parsed.data).eq("id", userId);
  fail(error, "Profil güncellenemedi");
  return true;
}

// ---------- Verilerimi indir ----------

export const EXPORT_VERSION = 1;

/** Kullanıcının fikirleri, sürümleri, raporları, kararları ve paylaşım linkleri (token özeti hariç) */
export async function fetchAccountExport(supabase: SupabaseClient, user: { id: string; email: string | null }, now = new Date()) {
  const [profile, ideas, shares] = await Promise.all([
    supabase.from("profiles").select("name, ui_language, report_language, daily_report_limit, created_at").eq("id", user.id).single(),
    supabase
      .from("ideas")
      .select(
        "id, title, status, improve_rounds, created_at, " +
          "idea_versions ( id, version_no, definition, approved_at, created_at, reports ( id, kind, score, content, created_at ) ), " +
          "decisions ( report_id, choice, note, created_at )",
      )
      // Sadece kendi fikirleri (kurumun diğer üyelerinin fikirleri dışa aktarılmaz)
      .eq("user_id", user.id)
      .order("created_at"),
    supabase.from("report_shares").select("id, report_id, created_at, expires_at, revoked_at, view_count").order("created_at"),
  ]);
  fail(profile.error, "Profil okunamadı");
  fail(ideas.error, "Fikirler okunamadı");
  fail(shares.error, "Paylaşımlar okunamadı");
  return {
    format: "startup-research-agent/export",
    version: EXPORT_VERSION,
    exported_at: now.toISOString(),
    account: { id: user.id, email: user.email },
    profile: profile.data,
    ideas: ideas.data ?? [],
    share_links: shares.data ?? [],
  };
}

/** İndirilen dosyanın adı */
export function exportFileName(now = new Date()): string {
  return `startup-research-agent-export-${now.toISOString().slice(0, 10)}.json`;
}
