import { createHash, randomBytes } from "node:crypto";

// Paylaşım linki token'ı: 32 bayt kriptografik rastgele değer, base64url
// (43 karakter, URL'de güvenli). Veritabanında sadece sha256 özeti (hex)
// saklanır; token sadece oluşturulduğu anda kullanıcıya gösterilir.

export const SHARE_TOKEN_BYTES = 32;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/** Seçilebilir süreler (gün) */
export const SHARE_DURATIONS = [1, 7, 30] as const;
export type ShareDuration = (typeof SHARE_DURATIONS)[number];

export function generateShareToken(): string {
  return randomBytes(SHARE_TOKEN_BYTES).toString("base64url");
}

/** Biçimi doğru mu? (veritabanına gitmeden önce) */
export function isShareToken(value: string): boolean {
  return TOKEN_PATTERN.test(value);
}

export function hashShareToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function shareExpiry(days: ShareDuration, now = new Date()): Date {
  return new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
}
