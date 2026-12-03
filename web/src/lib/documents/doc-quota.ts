import { quotaConfigFromEnv } from "../ideas/quota.ts";

// Belge özeti günlük sınırı (saf; test edilir). Özetleme bir tarama değildir:
// tarama kotasından düşmez ve iş (job) açmaz; ama her özet bir model çağrısı
// olduğu için kullanıcı başına ayrı bir günlük sınır vardır.
//
//   SRA_DAILY_DOC_LIMIT        kullanıcı başına günlük belge özeti (varsayılan 10; 0: kapalı)
//   SRA_QUOTA_BYPASS_USER_IDS  bu kullanıcılar bu sınıra da takılmaz
//
// Gün, tarama kotasıyla aynı: Europe/Istanbul gece yarısı (lib/ideas/day.ts).

export const DEFAULT_DAILY_DOC_LIMIT = 10;

type Env = Record<string, string | undefined>;

export type DocQuotaConfig = { limit: number; bypassUserIds: ReadonlySet<string> };

export function docQuotaConfigFromEnv(env: Env): DocQuotaConfig {
  const raw = env.SRA_DAILY_DOC_LIMIT?.trim();
  // Boş ya da geçersiz (negatif, sayı değil) değerde varsayılan; 0 geçerlidir
  const limit = raw && /^\d+$/.test(raw) ? Number(raw) : DEFAULT_DAILY_DOC_LIMIT;
  return { limit, bypassUserIds: quotaConfigFromEnv(env).bypassUserIds };
}

export type DocQuotaDecision =
  | { ok: true; bypassed: boolean }
  | { ok: false; error: "dailyDocLimit"; used: number; limit: number };

/** Kullanıcı bugün `used` özet yaptıysa bir tane daha yapabilir mi. */
export function evaluateDocQuota(used: number, userId: string, config: DocQuotaConfig): DocQuotaDecision {
  if (config.bypassUserIds.has(userId)) return { ok: true, bypassed: true };
  if (used >= config.limit) return { ok: false, error: "dailyDocLimit", used, limit: config.limit };
  return { ok: true, bypassed: false };
}

/** Bugünkü özet kayıtları (tablo: document_summary_usage; sadece user_id + zaman, içerik yok). */
export type DocUsageStore = {
  countToday: (userId: string) => Promise<number>;
  /** Bir kullanım kaydı ekler, id'sini döner. */
  insert: (userId: string) => Promise<string>;
  remove: (id: string) => Promise<void>;
};

export type DocReservation =
  | { ok: true; release: () => Promise<void> }
  | { ok: false; error: "dailyDocLimit"; used: number; limit: number }
  | { ok: false; error: "summarizeFailed" };

const noop = async () => {};

/**
 * Model çağrısından ÖNCE bir hak ayırır (kayıt eklenir), böylece aynı anda
 * gelen istekler de sayılır. Özet başarısız olursa çağıran release() ile hakkı
 * geri verir (kullanıcı bizim hatamız yüzünden hak kaybetmez). Muaf kullanıcı
 * sayılmaz; veritabanı okunamazsa muaf olmayan kullanıcı için model çağrılmaz.
 */
export async function reserveDocQuota(store: DocUsageStore, userId: string, config: DocQuotaConfig): Promise<DocReservation> {
  if (config.bypassUserIds.has(userId)) return { ok: true, release: noop };
  try {
    const decision = evaluateDocQuota(await store.countToday(userId), userId, config);
    if (!decision.ok) return decision;
    const id = await store.insert(userId);
    return { ok: true, release: () => store.remove(id).catch(() => {}) };
  } catch (error) {
    console.error("[doc-quota]", error instanceof Error ? error.message : String(error));
    return { ok: false, error: "summarizeFailed" };
  }
}
