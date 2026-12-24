import { createHash, randomBytes } from "node:crypto";

// Davet tokenı (saf; test edilir). Token crypto.randomBytes(32) ile üretilir, linkte düz metin
// (base64url) gider; veritabanında SADECE sha256 özeti (invitations.token_hash) saklanır.
// Tek kullanımlık (accepted_at), 7 gün geçerli (expires_at), admin iptal edebilir (revoked_at).

export const INVITE_TTL_DAYS = 7;
/** Sunucunun daveti kayıt için ayırma süresi (auth.users trigger'ı ile aynı: 15 dakika) */
export const INVITE_CLAIM_MINUTES = 15;

export function hashInviteToken(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function generateInviteToken(): { token: string; hash: string } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashInviteToken(token) };
}

/** Linkteki token biçimi (32 bayt base64url = 43 karakter); değilse veritabanına hiç sorulmaz */
export const isInviteTokenShape = (token: unknown): token is string =>
  typeof token === "string" && /^[A-Za-z0-9_-]{43}$/.test(token);

export const normalizeEmail = (email: string) => email.trim().toLowerCase();

export function inviteExpiresAt(now: Date): string {
  return new Date(now.getTime() + INVITE_TTL_DAYS * 24 * 3600 * 1000).toISOString();
}

export type InvitationRow = {
  id: string;
  org_id: string;
  email: string;
  role: "owner" | "member";
  expires_at: string;
  accepted_at: string | null;
  revoked_at: string | null;
};

export type InviteProblem = "notFound" | "expired" | "used" | "revoked" | "emailMismatch";

/**
 * Davet kullanılabilir mi. email verilirse davetteki e-postayla (büyük/küçük harf ve boşluk
 * farkı yok sayılarak) eşleşmeli.
 */
export function checkInvitation(
  invitation: InvitationRow | null | undefined,
  now: Date,
  email?: string,
): { ok: true; invitation: InvitationRow } | { ok: false; error: InviteProblem } {
  if (!invitation) return { ok: false, error: "notFound" };
  if (invitation.revoked_at) return { ok: false, error: "revoked" };
  if (invitation.accepted_at) return { ok: false, error: "used" };
  if (Date.parse(invitation.expires_at) <= now.getTime()) return { ok: false, error: "expired" };
  if (email !== undefined && normalizeEmail(email) !== normalizeEmail(invitation.email)) {
    return { ok: false, error: "emailMismatch" };
  }
  return { ok: true, invitation };
}

/** Davet durumu (admin listesi) */
export function invitationStatus(invitation: InvitationRow, now: Date): "pending" | "accepted" | "revoked" | "expired" {
  if (invitation.revoked_at) return "revoked";
  if (invitation.accepted_at) return "accepted";
  return Date.parse(invitation.expires_at) <= now.getTime() ? "expired" : "pending";
}
