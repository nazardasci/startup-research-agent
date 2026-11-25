import { startOfDayIso, APP_TIME_ZONE } from "../ideas/day.ts";

// Ayarlar > Kullanım (saf; test edilir). Günlük hak, onay ve karar
// API'lerindeki kuralla aynı: bugün (Europe/Istanbul) açılan iş sayısı.

export type DailyUsage = {
  limit: number;
  used: number;
  remaining: number;
  /** Hakkın yenileneceği an: yarının başlangıcı (UTC ISO) */
  resetsAt: string;
};

/** Yarının (timeZone'da) başlangıcı */
export function nextResetIso(now: Date, timeZone: string = APP_TIME_ZONE): string {
  const today = Date.parse(startOfDayIso(now, timeZone));
  // 36 saat sonrası her zaman yarının içindedir (yaz saati geçişleri dahil)
  return startOfDayIso(new Date(today + 36 * 3600 * 1000), timeZone);
}

export function dailyUsage(limit: number, used: number, now: Date): DailyUsage {
  const safeLimit = Math.max(0, Math.floor(limit));
  const safeUsed = Math.max(0, Math.floor(used));
  return { limit: safeLimit, used: safeUsed, remaining: Math.max(0, safeLimit - safeUsed), resetsAt: nextResetIso(now) };
}
