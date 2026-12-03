import { startOfDayIso, APP_TIME_ZONE } from "../ideas/day.ts";

// Günlük hakların yenilenme anı (saf; test edilir). Kota kuralları: lib/ideas/quota.ts.

/** Yarının (timeZone'da) başlangıcı */
export function nextResetIso(now: Date, timeZone: string = APP_TIME_ZONE): string {
  const today = Date.parse(startOfDayIso(now, timeZone));
  // 36 saat sonrası her zaman yarının içindedir (yaz saati geçişleri dahil)
  return startOfDayIso(new Date(today + 36 * 3600 * 1000), timeZone);
}
