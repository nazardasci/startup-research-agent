// Günlük limit için "bugünün başlangıcı": verilen saat diliminde gece yarısı,
// UTC ISO metni olarak. (Uygulamanın saat dilimi: Europe/Istanbul, bkz. i18n/request.ts)

export const APP_TIME_ZONE = "Europe/Istanbul";

/** O andaki saat dilimi farkı (ms): yerel duvar saati - UTC. */
function offsetMs(instant: Date, timeZone: string): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    })
      .formatToParts(instant)
      .map((p) => [p.type, p.value]),
  );
  const wall = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return wall - Math.floor(instant.getTime() / 1000) * 1000;
}

/** now anının, timeZone'daki gününün başlangıcı (UTC ISO). */
export function startOfDayIso(now: Date, timeZone: string = APP_TIME_ZONE): string {
  const local = new Date(now.getTime() + offsetMs(now, timeZone));
  const midnightWall = Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate());
  // Gece yarısındaki farkı kullan (yaz saati geçişi olan bölgeler için)
  const guess = midnightWall - offsetMs(now, timeZone);
  return new Date(midnightWall - offsetMs(new Date(guess), timeZone)).toISOString();
}
