import { isAdminUser } from "./policy.ts";
import type { RateLimiter } from "./rate-limit.ts";

// Yönetim uçlarının kapısı (saf; test edilir): oturum yok ya da yönetici değil -> 404 (uç
// varlığı belli olmaz); yöneticinin hız sınırı aşıldıysa 429.

export type AdminGate = { ok: true; userId: string } | { ok: false; status: 404 | 429 };

export function adminGate(
  userId: string | null | undefined,
  env: Record<string, string | undefined>,
  limiter: RateLimiter,
  now = Date.now(),
): AdminGate {
  if (!userId || !isAdminUser(userId, env)) return { ok: false, status: 404 };
  if (!limiter(`admin:${userId}`, now)) return { ok: false, status: 429 };
  return { ok: true, userId };
}
