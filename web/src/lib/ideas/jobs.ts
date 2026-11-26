import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { startOfDayIso } from "@/lib/ideas/day";
import { isDailyLimitReached } from "@/lib/ideas/decision";
import { triggerWorker } from "@/lib/server/trigger-worker";

// İş (jobs) açmanın ortak kuralları: /api/ideas (ilk tarama) ve
// /api/ideas/[id]/decision (iyileştirme taraması, derin araştırma).

// Her işin maliyet üst sınırı (CLAUDE.md kural 4). Servisler ücretsiz katmanda;
// worker harcamayı liste fiyatlarıyla tahmin eder (packages/agents/src/cost.ts).
// Hızlı tarama ≈ 0.07 USD (8 Tavily araması + Groq) + ön rapor (Gemini) ≈ 0.01-0.03;
// Groq sınırına takılıp Gemini'ye düşen her ajan ≈ +0.015 USD. 0.25 bu durumlara pay bırakır.
export const SCAN_BUDGET_USD = 0.25;
// Derin araştırma henüz yazılmadı; iş kuyrukta bekler. Sınır, derin ajanlar
// yazılınca ölçümle gözden geçirilmeli.
export const DEEP_BUDGET_USD = 1;

export type Locale = "tr" | "en";

export type Quota =
  | { ok: true; reportLanguage: Locale }
  | { ok: false; error: "createFailed" }
  | { ok: false; error: "dailyLimit"; limit: number };

/**
 * Günlük limit: bugün (Europe/Istanbul) açılan iş sayısı < profiles.daily_report_limit.
 * RLS sayesinde sadece kullanıcının kendi işleri sayılır. Rapor dili: istekteki
 * arayüz dili, yoksa profildeki varsayılan.
 */
export async function checkDailyQuota(supabase: SupabaseClient, userId: string, locale?: Locale): Promise<Quota> {
  const [{ data: profile, error: profileError }, { count, error: countError }] = await Promise.all([
    supabase.from("profiles").select("daily_report_limit, report_language").eq("id", userId).single(),
    supabase.from("jobs").select("id", { count: "exact", head: true }).gte("created_at", startOfDayIso(new Date())),
  ]);
  if (profileError || countError || count === null || !profile) return { ok: false, error: "createFailed" };
  if (isDailyLimitReached(count, profile.daily_report_limit)) return { ok: false, error: "dailyLimit", limit: profile.daily_report_limit };
  return { ok: true, reportLanguage: locale ?? (profile.report_language === "en" ? "en" : "tr") };
}

export type NewJob = {
  idea_version_id: string;
  type: "scan" | "deep";
  budget_usd: number;
};

/**
 * İşi service role ile kuyruğa ekler (kullanıcının jobs'a yazma izni yok).
 * Kuyruğa iş yazan TEK yer burasıdır: başarılı eklemeden sonra GitHub Actions
 * worker'ı yanıt gönderildikten sonra tetiklenir (env yoksa atlanır). Rota sonradan
 * işi geri alsa bile zarar yok: worker boş kuyruğu görüp çıkar.
 */
export async function insertJob(admin: SupabaseClient, job: NewJob, reportLanguage: Locale) {
  const row = { ...job, status: "queued" };
  let result = await admin.from("jobs").insert({ ...row, report_language: reportLanguage });
  // jobs.report_language migration'ı (20261115000001) henüz uygulanmadıysa
  // PostgREST sütunu tanımaz (PGRST204). İş yine açılsın; worker profile düşer.
  if (result.error?.code === "PGRST204") {
    console.warn("[jobs] jobs.report_language sütunu yok; migration 20261115000001 uygulanmalı");
    result = await admin.from("jobs").insert(row);
  }
  if (!result.error) triggerWorker();
  return result;
}
