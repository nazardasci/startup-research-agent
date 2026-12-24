import type { IdeaDefinition } from "@sra/shared";
import type { DefineAnswer, DefineResult } from "@sra/agents";
import { env } from "./env";
import type { QuotaView } from "../../../web/src/lib/ideas/quota.ts";
import { getJson, postJson, shareUrl, type ApiResult, type FlowError } from "./http";
import { supabase } from "./supabase";
import { jobLocaleFor } from "./first-run";
import type { Locale } from "./translate";

// Web API'si (EXPO_PUBLIC_API_URL). Ağır işler (model çağrısı, iş kuyruğu,
// çeviri, PDF) sunucuda kalır; mobil sadece kullanıcının Supabase oturum
// token'ını gönderir (Authorization: Bearer). Hata kodları web ile aynı.
// (@sra/agents'tan sadece tip alınır; model kodu uygulamaya girmez.)

export type { ApiFailure, ApiResult, FlowError } from "./http";
export type { QuotaView } from "../../../web/src/lib/ideas/quota.ts";
export { QUOTA_ERRORS, quotaParams, shareUrl } from "./http";

async function accessToken(): Promise<string | null> {
  // getSession süresi dolmak üzere olan token'ı yeniler
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

async function post<T, E extends string>(path: string, body: unknown, fallback: E, codes: readonly string[]) {
  return postJson<T, E>(fetch, `${env.apiUrl}${path}`, await accessToken(), body, fallback, codes);
}

// ---------- Tanım ve kayıt (IdeaFlow.errors.*) ----------

/** Tanım adımı: metin + cevaplar -> sorular | tanım | ret gerekçesi. Günlük limit doluysa model çağrılmaz (dailyLimit). */
export async function defineIdea(input: { locale: Locale; text: string; round: number; answers: DefineAnswer[] }) {
  const result = await postJson<DefineResult | { status: "error"; error: FlowError; used?: number; limit?: number }>(
    fetch,
    `${env.apiUrl}/api/ideas/define`,
    await accessToken(),
    input,
    "defineFailed",
  );
  if (result.ok && result.data.status === "error") {
    const { error, used, limit } = result.data;
    return { ok: false as const, code: error, ...(used != null ? { used } : {}), ...(limit != null ? { limit } : {}) };
  }
  return result as ApiResult<DefineResult>;
}

/** Onaylanan tanımı kaydeder, taramayı kuyruğa alır -> fikir id'si */
/**
 * Rapor dili: arayüz es/ru ise o dil (jobLocaleFor), tr/en ise gönderilmez ve
 * sunucu profildeki varsayılan rapor dilini (Ayarlar) kullanır.
 */
export async function createIdea(definition: IdeaDefinition, locale: Locale) {
  const reportLocale = jobLocaleFor(locale);
  const body = reportLocale ? { definition, locale: reportLocale } : { definition };
  const result = await postJson<{ id?: string }>(fetch, `${env.apiUrl}/api/ideas`, await accessToken(), body, "createFailed");
  if (result.ok && !result.data.id) return { ok: false as const, code: "createFailed" as const };
  return result as ApiResult<{ id: string }>;
}

// ---------- Günlük kota ----------

/** Bugün kalan hak (GET /api/quota; limitler sunucu env'inde). Okunamazsa null: ekran satırı gizler. */
export async function fetchQuota(): Promise<QuotaView | null> {
  return getJson<QuotaView>(fetch, `${env.apiUrl}/api/quota`, await accessToken());
}

// ---------- Kararlar (IdeaDetailPage.decision.errors.*) ----------

export const DECISION_ERRORS = [
  "unauthorized",
  "invalidInput",
  "notFound",
  "alreadyDecided",
  "noRoundsLeft",
  "dailyLimit",
  "dailyDeepLimit",
  "globalLimit",
  "orgMonthlyLimit",
  "orgMonthlyDeepLimit",
  "orgBudget",
  "improveFailed",
  "noChange",
  "scanRunning",
  "failed",
] as const;
export type DecisionError = (typeof DECISION_ERRORS)[number];

export type DecisionBody =
  | { choice: "reject"; reportId: string }
  | { choice: "accept"; reportId: string; locale: Locale }
  | { choice: "improve"; reportId: string; locale: Locale; change: string }
  | { choice: "retry"; locale: Locale };

/** Ele / İyileştir / Kabul et / taramayı yeniden dene (web: DecisionPanel) */
export function decide(ideaId: string, body: DecisionBody) {
  return post<{ ok: true }, DecisionError>(`/api/ideas/${ideaId}/decision`, body, "failed", DECISION_ERRORS);
}

// ---------- Rapor: çeviri, PDF, paylaşım ----------

export const REPORT_ERRORS = ["unauthorized", "invalidInput", "notFound", "failed"] as const;
export type ReportError = (typeof REPORT_ERRORS)[number];

/** Rapor arayüz dilinde değilse sunucu çevirir ve önbelleğe yazar (birkaç dakika sürebilir) */
export function translateReport(reportId: string, locale: Locale) {
  return post<{ ok: true; translated: boolean }, ReportError>(`/api/reports/${reportId}/translate`, { locale }, "failed", REPORT_ERRORS);
}

/** Detaylı raporun bu dildeki PDF'i için 60 sn geçerli imzalı indirme adresi */
export function reportPdfUrl(reportId: string, locale: Locale) {
  return post<{ url: string }, ReportError>(`/api/reports/${reportId}/pdf`, { locale }, "failed", REPORT_ERRORS);
}

export const SHARE_DAYS = [1, 7, 30] as const;
export type ShareDays = (typeof SHARE_DAYS)[number];

/** Giriş gerektirmeyen, salt okunur paylaşım linki (token sadece bu yanıtta döner) */
export async function createShareLink(reportId: string, days: ShareDays, locale: Locale) {
  const result = await post<{ token?: string }, ReportError>(`/api/reports/${reportId}/share`, { days }, "failed", REPORT_ERRORS);
  if (!result.ok) return result;
  if (!result.data.token) return { ok: false as const, code: "failed" as const };
  return { ok: true as const, data: { url: shareUrl(env.apiUrl, locale, result.data.token) } };
}
