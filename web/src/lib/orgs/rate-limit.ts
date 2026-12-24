// Basit hız sınırı (bellekte, sabit pencere). /invite ve /api/admin/* için: token tahminini
// ve kötüye kullanımı yavaşlatır. Sunucusuz ortamda her örneğin kendi sayacı vardır (en iyi
// çaba); asıl güvenlik 256 bit rastgele token ve tek kullanımlıktır.

export type RateLimiter = (key: string, now?: number) => boolean;

export function createRateLimiter(limit: number, windowMs: number, maxKeys = 10_000): RateLimiter {
  const hits = new Map<string, { count: number; start: number }>();
  return (key, now = Date.now()) => {
    const entry = hits.get(key);
    if (!entry || now - entry.start >= windowMs) {
      if (hits.size >= maxKeys) hits.clear();
      hits.set(key, { count: 1, start: now });
      return true;
    }
    entry.count++;
    return entry.count <= limit;
  };
}

/** İsteğin istemci anahtarı (proxy başlığı; yoksa "unknown") */
export function clientKey(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || headers.get("x-real-ip")?.trim() || "unknown";
}

/** Davet sayfası ve kabulü: IP başına 10 dakikada 20 */
export const inviteLimiter = createRateLimiter(20, 10 * 60 * 1000);
/** Admin uçları: kullanıcı başına dakikada 60 */
export const adminLimiter = createRateLimiter(60, 60 * 1000);
