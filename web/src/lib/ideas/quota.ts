import { nextResetIso } from "../account/usage.ts";
import { startOfDayIso } from "./day.ts";

// Günlük kota kuralları (saf; test edilir). Amaç: Groq / Gemini / Tavily ücretsiz
// katman kotası birkaç kullanıcıda bitmesin. Sunucuda iş açan tek yer
// (jobs.ts > insertJob) ve ön kontroller (tanım adımı, karar) bu kuralları kullanır;
// web ve mobil aynı kurala tabidir.
//
//   SRA_DAILY_SCAN_LIMIT        kullanıcı başına ön tarama + iyileştirme/yeniden tarama (varsayılan 3)
//   SRA_DAILY_DEEP_LIMIT        kullanıcı başına derin araştırma (varsayılan 1)
//   SRA_GLOBAL_DAILY_JOB_LIMIT  tüm kullanıcıların toplam işi (varsayılan 30)
//   SRA_QUOTA_BYPASS_USER_IDS   virgülle ayrılmış user id'ler: hiçbir sınıra takılmaz
//
// Gün Europe/Istanbul gece yarısında başlar. Başarısız (failed) işler sayılmaz:
// kullanıcı bizim hatamız yüzünden hak kaybetmez.

export type JobKind = "scan" | "deep";

export const DEFAULT_DAILY_SCAN_LIMIT = 3;
export const DEFAULT_DAILY_DEEP_LIMIT = 1;
export const DEFAULT_GLOBAL_DAILY_JOB_LIMIT = 30;

export type QuotaConfig = {
  scanLimit: number;
  deepLimit: number;
  globalLimit: number;
  bypassUserIds: ReadonlySet<string>;
};

type Env = Record<string, string | undefined>;

/** Boş ya da geçersiz (negatif, sayı değil) değerde varsayılan kullanılır; 0 geçerlidir (kapalı). */
function limitFrom(raw: string | undefined, fallback: number): number {
  const value = raw?.trim();
  if (!value || !/^\d+$/.test(value)) return fallback;
  return Number(value);
}

export function quotaConfigFromEnv(env: Env): QuotaConfig {
  return {
    scanLimit: limitFrom(env.SRA_DAILY_SCAN_LIMIT, DEFAULT_DAILY_SCAN_LIMIT),
    deepLimit: limitFrom(env.SRA_DAILY_DEEP_LIMIT, DEFAULT_DAILY_DEEP_LIMIT),
    globalLimit: limitFrom(env.SRA_GLOBAL_DAILY_JOB_LIMIT, DEFAULT_GLOBAL_DAILY_JOB_LIMIT),
    bypassUserIds: new Set(
      (env.SRA_QUOTA_BYPASS_USER_IDS ?? "")
        .split(",")
        .map((id) => id.trim())
        .filter(Boolean),
    ),
  };
}

/** Bugünkü bir iş (jobs + idea_versions -> ideas.user_id). */
export type QuotaJob = { type: string; status: string; created_at: string; user_id: string };

export type QuotaUsage = { scan: number; deep: number; global: number };

/** Bugün (timeZone'da) açılmış, başarısız olmamış işler: kullanıcınınkiler türüne göre, global toplam. */
export function countUsage(jobs: readonly QuotaJob[], userId: string, now: Date): QuotaUsage {
  const start = Date.parse(startOfDayIso(now));
  const usage: QuotaUsage = { scan: 0, deep: 0, global: 0 };
  for (const job of jobs) {
    if (job.status === "failed" || Date.parse(job.created_at) < start) continue;
    usage.global++;
    if (job.user_id !== userId) continue;
    if (job.type === "scan") usage.scan++;
    else if (job.type === "deep") usage.deep++;
  }
  return usage;
}

export type QuotaDenied =
  | { error: "dailyLimit" | "dailyDeepLimit"; used: number; limit: number }
  | { error: "globalLimit" };

export type QuotaDecision = { ok: true } | ({ ok: false } & QuotaDenied);

export const isBypassed = (userId: string, config: QuotaConfig) => config.bypassUserIds.has(userId);

/**
 * evaluateQuota seçenekleri.
 *   userLimits: false -> kullanıcının kendi günlük sınırı uygulanmaz, GLOBAL sınır
 *                       yine uygulanır (toplu değerlendirme: izinli hesabın gruptaki fikirleri).
 *   count             -> aynı anda açılacak iş sayısı; sınırda hepsine yer olmalı.
 */
export type QuotaCheckOptions = { userLimits?: boolean; count?: number };

/** Yeni `count` tane `kind` işi açılabilir mi. Önce kullanıcının kendi sınırı (daha açıklayıcı mesaj), sonra global. */
export function evaluateQuota(
  kind: JobKind,
  usage: QuotaUsage,
  userId: string,
  config: QuotaConfig,
  options: QuotaCheckOptions = {},
): QuotaDecision {
  // SRA_QUOTA_BYPASS_USER_IDS: hiçbir sınıra takılmaz (değişmedi)
  if (isBypassed(userId, config)) return { ok: true };
  const count = Math.max(1, options.count ?? 1);
  if (options.userLimits !== false) {
    const used = kind === "scan" ? usage.scan : usage.deep;
    const limit = kind === "scan" ? config.scanLimit : config.deepLimit;
    if (used + count > limit) return { ok: false, error: kind === "scan" ? "dailyLimit" : "dailyDeepLimit", used, limit };
  }
  if (usage.global + count > config.globalLimit) return { ok: false, error: "globalLimit" };
  return { ok: true };
}

export type KindRemaining = { used: number; limit: number; remaining: number };

/** Arayüzde gösterilen kalan hak. unlimited: muaf kullanıcı (sayılar yine döner). */
export type QuotaStatus = {
  scan: KindRemaining;
  deep: KindRemaining;
  unlimited: boolean;
  /** Global sınır doldu: kullanıcının hakkı olsa da yeni iş açılamaz */
  systemBusy: boolean;
};

export function quotaStatus(usage: QuotaUsage, userId: string, config: QuotaConfig): QuotaStatus {
  const unlimited = isBypassed(userId, config);
  const of = (used: number, limit: number): KindRemaining => ({ used, limit, remaining: Math.max(0, limit - used) });
  return {
    scan: of(usage.scan, config.scanLimit),
    deep: of(usage.deep, config.deepLimit),
    unlimited,
    systemBusy: !unlimited && usage.global >= config.globalLimit,
  };
}

/** HTTP yanıtı: kota reddi her zaman 429 ve { error, used?, limit? } (web ve mobil aynı biçimi okur). */
export function quotaDeniedBody(denied: QuotaDenied): Record<string, unknown> {
  return denied.error === "globalLimit" ? { error: "globalLimit" } : { error: denied.error, used: denied.used, limit: denied.limit };
}

/** GET /api/quota yanıtı ve Ayarlar > Kullanım: kalan hak + yenilenme anı (yarın 00:00, Türkiye saati). */
export type QuotaView = QuotaStatus & { resetsAt: string };

export function quotaView(status: QuotaStatus, now: Date): QuotaView {
  return { ...status, resetsAt: nextResetIso(now) };
}
