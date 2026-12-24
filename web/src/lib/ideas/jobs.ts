import "server-only";
import type { ReportLanguage } from "@sra/shared";
import type { SupabaseClient } from "@supabase/supabase-js";
import { startOfDayIso } from "@/lib/ideas/day";
import { jobReportLanguage } from "@/lib/ideas/report-language";
import {
  countUsage,
  evaluateJobQuota,
  isBypassed,
  quotaConfigFromEnv,
  quotaStatus,
  type JobKind,
  type OrgQuota,
  type QuotaDenied,
  type QuotaJob,
  type QuotaStatus,
  type QuotaUsage,
} from "@/lib/ideas/quota";
import { loadOrgUsage } from "@/lib/orgs/membership";
import { membershipOf } from "@/lib/orgs/server";
import { triggerWorker } from "@/lib/server/trigger-worker";
import { createAdminClient } from "@/lib/supabase/admin";

// İş (jobs) açmanın ortak kuralları: /api/ideas (ilk tarama) ve
// /api/ideas/[id]/decision (iyileştirme taraması, yeniden tarama, derin araştırma).
// Günlük kota kuralları: lib/ideas/quota.ts.

// Her işin maliyet üst sınırı (CLAUDE.md kural 4). Servisler ücretsiz katmanda;
// worker harcamayı liste fiyatlarıyla tahmin eder (packages/agents/src/cost.ts).
// Hızlı tarama ≈ 0.07 USD (8 Tavily araması + Groq) + ön rapor (Gemini) ≈ 0.01-0.03;
// Groq sınırına takılıp Gemini'ye düşen her ajan ≈ +0.015 USD. 0.25 bu durumlara pay bırakır.
export const SCAN_BUDGET_USD = 0.25;
// Derin araştırma henüz yazılmadı; iş kuyrukta bekler. Sınır, derin ajanlar
// yazılınca ölçümle gözden geçirilmeli.
export const DEEP_BUDGET_USD = 1;

/** İşin rapor dili: web tr/en gönderir, mobil es/ru da gönderebilir (arayüz dili ayrı: routing.locales) */
export type Locale = ReportLanguage;

export type Quota =
  | { ok: true; reportLanguage: Locale }
  | { ok: false; error: "createFailed" }
  | ({ ok: false } & QuotaDenied);

type JobRow = {
  type: string;
  status: string;
  created_at: string;
  idea_versions: { ideas: { user_id: string } | { user_id: string }[] | null } | { ideas: unknown }[] | null;
};

const one = <T>(value: T | T[] | null | undefined): T | undefined => (Array.isArray(value) ? value[0] : (value ?? undefined));

/**
 * Bugünkü (Europe/Istanbul), başarısız olmamış işlerin hepsi, sahipleriyle.
 * Kullanıcının jobs'ı sadece kendi işleriyle görebildiği için global sayım service
 * role ister. Günde en fazla SRA_GLOBAL_DAILY_JOB_LIMIT kadar satır döner.
 */
async function loadUsage(admin: SupabaseClient, userId: string, now: Date): Promise<QuotaUsage> {
  const { data, error } = await admin
    .from("jobs")
    .select("type, status, created_at, idea_versions ( ideas ( user_id ) )")
    .gte("created_at", startOfDayIso(now))
    .neq("status", "failed");
  if (error || !data) throw new Error(`jobs sayılamadı: ${error?.message}`);
  const jobs: QuotaJob[] = (data as JobRow[]).map((row) => {
    const version = one(row.idea_versions) as { ideas: unknown } | undefined;
    const idea = one(version?.ideas as { user_id: string } | { user_id: string }[] | null);
    return { type: row.type, status: row.status, created_at: row.created_at, user_id: idea?.user_id ?? "" };
  });
  return countUsage(jobs, userId, now);
}

/**
 * skipUserQuota: kullanıcının kendi günlük sınırı (SRA_DAILY_SCAN_LIMIT /
 * SRA_DAILY_DEEP_LIMIT) uygulanmaz; GLOBAL sınır (SRA_GLOBAL_DAILY_JOB_LIMIT)
 * her zaman uygulanır. SADECE toplu değerlendirme yolları, izinli hesap
 * (SRA_BATCH_USER_IDS) ve o hesabın bir gruptaki (ideas.batch_id) fikri için verir.
 * jobCount: ön kontrolde, aynı istekte açılacak iş sayısı (global sınırda hepsine yer olmalı).
 * triggerWorker: false ise worker tetiklenmez (çağıran birden çok iş açıp
 * sonunda bir kez tetikler).
 */
export type JobQuotaOptions = { skipUserQuota?: boolean; jobCount?: number; triggerWorker?: boolean };

/**
 * Kullanıcı bir kurumun üyesiyse kurumun limitleri ve bu ayki kullanımı (kurum kotası
 * kişisel günlük kotanın yerine geçer). Muaf kullanıcıda ya da kurumsuzsa null.
 */
async function orgQuotaFor(admin: SupabaseClient, userId: string, now: Date): Promise<OrgQuota | null> {
  if (isBypassed(userId, quotaConfigFromEnv(process.env))) return null;
  const membership = await membershipOf(userId);
  if (!membership) return null;
  return { limits: membership.org, usage: await loadOrgUsage(admin, membership.org.id, now) };
}

/**
 * Ön kontrol (model çağrısı, karar ve kayıtlardan ÖNCE): kullanıcı bugün `kind`
 * türünde yeni bir iş açabilir mi. Asıl kontrol insertJob içinde tekrarlanır.
 * Rapor dili: istekteki arayüz dili, yoksa profildeki varsayılan.
 */
export async function checkDailyQuota(
  supabase: SupabaseClient,
  userId: string,
  kind: JobKind,
  locale?: Locale,
  now = new Date(),
  options: JobQuotaOptions = {},
): Promise<Quota> {
  try {
    const admin = createAdminClient();
    const [{ data: profile, error: profileError }, usage, org] = await Promise.all([
      supabase.from("profiles").select("report_language").eq("id", userId).single(),
      loadUsage(admin, userId, now),
      orgQuotaFor(admin, userId, now),
    ]);
    if (profileError || !profile) return { ok: false, error: "createFailed" };
    const decision = evaluateJobQuota(kind, usage, userId, quotaConfigFromEnv(process.env), org, {
      userLimits: !options.skipUserQuota,
      count: options.jobCount,
    });
    if (!decision.ok) return decision;
    return { ok: true, reportLanguage: jobReportLanguage(locale, profile.report_language) };
  } catch (error) {
    console.error("[quota]", error instanceof Error ? error.message : String(error));
    return { ok: false, error: "createFailed" };
  }
}

/** Arayüz için kalan hak (web: fikir girişi ve Ayarlar; mobil: GET /api/quota). */
export async function getQuotaStatus(userId: string, now = new Date()): Promise<QuotaStatus> {
  const admin = createAdminClient();
  // Kurum üyesi: sayılar kurumun aylık kotası (kişisel günlük kota uygulanmıyor)
  const [usage, org] = await Promise.all([loadUsage(admin, userId, now), orgQuotaFor(admin, userId, now)]);
  return quotaStatus(usage, userId, quotaConfigFromEnv(process.env), org);
}

export type NewJob = {
  idea_version_id: string;
  type: JobKind;
  budget_usd: number;
};

export type InsertJobResult = {
  error: { message: string; code?: string } | null;
  /** Kota doluysa iş eklenmedi (error da dolu): rota 429 ve quotaDeniedBody döner */
  denied: QuotaDenied | null;
};

/**
 * İşi service role ile kuyruğa ekler (kullanıcının jobs'a yazma izni yok).
 * Kuyruğa iş yazan TEK yer burasıdır, bu yüzden günlük kota da burada son kez
 * kontrol edilir (web ve mobil aynı kurala tabi). Başarılı eklemeden sonra GitHub
 * Actions worker'ı yanıt gönderildikten sonra tetiklenir (env yoksa atlanır). Rota
 * sonradan işi geri alsa bile zarar yok: worker boş kuyruğu görüp çıkar.
 */
export async function insertJob(
  admin: SupabaseClient,
  job: NewJob,
  reportLanguage: Locale,
  userId: string,
  options: JobQuotaOptions = {},
): Promise<InsertJobResult> {
  let usage: QuotaUsage;
  let org: OrgQuota | null;
  try {
    const now = new Date();
    [usage, org] = await Promise.all([loadUsage(admin, userId, now), orgQuotaFor(admin, userId, now)]);
  } catch (error) {
    return { error: { message: error instanceof Error ? error.message : String(error) }, denied: null };
  }
  // Tek iş eklenir (jobCount burada yok: önceki eklemeler usage'da zaten sayılı)
  const decision = evaluateJobQuota(job.type, usage, userId, quotaConfigFromEnv(process.env), org, {
    userLimits: !options.skipUserQuota,
  });
  if (!decision.ok) return { error: { message: `quota: ${decision.error}` }, denied: decision };

  const row = { ...job, status: "queued" };
  let result = await admin.from("jobs").insert({ ...row, report_language: reportLanguage });
  // jobs.report_language migration'ı (20261115000001) henüz uygulanmadıysa
  // PostgREST sütunu tanımaz (PGRST204). İş yine açılsın; worker profile düşer.
  if (result.error?.code === "PGRST204") {
    console.warn("[jobs] jobs.report_language sütunu yok; migration 20261115000001 uygulanmalı");
    result = await admin.from("jobs").insert(row);
  }
  // es/ru işleri için jobs.report_language kısıtının genişletilmesi gerekir (check_violation)
  if (result.error?.code === "23514" && (reportLanguage === "es" || reportLanguage === "ru")) {
    console.error("[jobs] jobs.report_language es/ru kabul etmiyor; migration 20261203000001 uygulanmalı");
  }
  if (!result.error && options.triggerWorker !== false) triggerWorker();
  return { error: result.error, denied: null };
}
