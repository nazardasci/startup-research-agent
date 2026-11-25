import type { Quota } from "./jobs";

// Tanım adımının günlük limit kapısı (saf; test edilir). Limit doluysa model
// çağrılmaz, soru sorulmaz; kullanıcı onay adımına gelmeden anlaşılır mesajı görür.

export type DefineQuotaError = { status: "error"; error: "dailyLimit"; limit: number } | { status: "error"; error: "defineFailed" };

/** null: devam edilebilir */
export function quotaFailure(quota: Quota): DefineQuotaError | null {
  if (quota.ok) return null;
  if (quota.error === "dailyLimit") return { status: "error", error: "dailyLimit", limit: quota.limit };
  return { status: "error", error: "defineFailed" };
}
