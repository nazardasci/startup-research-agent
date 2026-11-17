// Basit hız sınırı (sabit pencere, süreç belleğinde): paylaşım sayfası ve
// paylaşım API'leri için IP başına dakikada SHARE_RATE_LIMIT istek.
// Tek sunucu süreci için yeterli; birden fazla örnekte her biri kendi sayar.

export const SHARE_RATE_LIMIT = 30;
export const SHARE_RATE_WINDOW_MS = 60_000;
const MAX_KEYS = 10_000;

type Bucket = { count: number; resetAt: number };

export function createRateLimiter(limit = SHARE_RATE_LIMIT, windowMs = SHARE_RATE_WINDOW_MS) {
  const buckets = new Map<string, Bucket>();
  return function allow(key: string, now = Date.now()): boolean {
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      // Bellek büyümesin: dolunca süresi geçenleri temizle
      if (buckets.size >= MAX_KEYS) {
        for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
        if (buckets.size >= MAX_KEYS) buckets.clear();
      }
      bucket = { count: 0, resetAt: now + windowMs };
      buckets.set(key, bucket);
    }
    bucket.count++;
    return bucket.count <= limit;
  };
}

/** İsteğin IP'si (proxy başlıklarından; yoksa "unknown") */
export function clientIp(headers: Headers): string {
  const forwarded = headers.get("x-forwarded-for")?.split(",")[0]?.trim();
  return forwarded || headers.get("x-real-ip")?.trim() || "unknown";
}

/** Paylaşım istekleri için ortak sınırlayıcı (aynı süreçteki tüm çağrılar) */
const shared = createRateLimiter();
export function allowShareRequest(headers: Headers): boolean {
  return shared(clientIp(headers));
}
