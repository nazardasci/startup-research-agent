import type { Quota } from "./jobs";

// Tanım adımının günlük limit kapısı (saf; test edilir). Limit doluysa model
// çağrılmaz, soru sorulmaz; kullanıcı onay adımına gelmeden anlaşılır mesajı görür.
// Tanım adımı yeni bir TARAMA'ya gider: "scan" kotası ve global sınır kontrol edilir.

export type DefineQuotaError =
  | { status: "error"; error: "dailyLimit" | "orgMonthlyLimit"; used: number; limit: number }
  | { status: "error"; error: "globalLimit" | "orgBudget" }
  | { status: "error"; error: "defineFailed" };

/** null: devam edilebilir */
export function quotaFailure(quota: Quota): DefineQuotaError | null {
  if (quota.ok) return null;
  if (quota.error === "dailyLimit") return { status: "error", error: "dailyLimit", used: quota.used, limit: quota.limit };
  if (quota.error === "orgMonthlyLimit") return { status: "error", error: "orgMonthlyLimit", used: quota.used, limit: quota.limit };
  if (quota.error === "globalLimit" || quota.error === "orgBudget") return { status: "error", error: quota.error };
  // createFailed (veritabanı okunamadı) ya da beklenmedik dailyDeepLimit: model çağrılmaz
  return { status: "error", error: "defineFailed" };
}
