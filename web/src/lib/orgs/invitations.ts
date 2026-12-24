import type { SupabaseClient } from "@supabase/supabase-js";
import {
  checkInvitation,
  hashInviteToken,
  INVITE_CLAIM_MINUTES,
  isInviteTokenShape,
  normalizeEmail,
  type InvitationRow,
  type InviteProblem,
} from "./invite-token.ts";

// Davetle kayıt ve davet kabulü (service role istemcisiyle; çağıran hız sınırını ve oturumu
// kontrol eder). Saf modül (server-only import etmez): testte sahte istemciyle denenir.
//
// Kayıt sırası (kayıt kapalıyken tek yol):
//   1. Token biçimi -> sha256 -> invitations satırı (düz token hiçbir yerde saklanmaz)
//   2. Geçerlilik: iptal / kullanılmış / süresi geçmiş değil, e-posta davettekiyle aynı
//   3. Ayırma (claimed_at): koşullu güncelleme; aynı anda iki istekten sadece biri geçer.
//      auth.users trigger'ı (signup_gate) sadece son 15 dakikada ayrılmış davetin e-postasına
//      hesap açtırır: mobil / doğrudan Supabase kaydı bu yüzden reddedilir.
//   4. Hesap: admin.createUser (e-posta onaylı: davet linki admin tarafından elden verildi)
//   5. Üyelik + accepted_at (tek kullanımlık). Üyelik yazılamazsa hesap geri silinir.

export type InviteError = InviteProblem | "emailExists" | "alreadyMember" | "failed";

export type InvitationWithOrg = InvitationRow & { org_name: string };

const INVITATION_COLUMNS = "id, org_id, email, role, expires_at, accepted_at, revoked_at, organizations ( name )";

function toInvitation(row: Record<string, unknown>): InvitationWithOrg {
  const org = Array.isArray(row.organizations) ? row.organizations[0] : row.organizations;
  return {
    id: String(row.id),
    org_id: String(row.org_id),
    email: String(row.email),
    role: row.role === "owner" ? "owner" : "member",
    expires_at: String(row.expires_at),
    accepted_at: (row.accepted_at as string | null) ?? null,
    revoked_at: (row.revoked_at as string | null) ?? null,
    org_name: String((org as { name?: string } | null)?.name ?? ""),
  };
}

/** Linkteki tokenın daveti (yoksa / biçim bozuksa null; veritabanına sadece özet gider) */
export async function findInvitation(admin: SupabaseClient, token: string): Promise<InvitationWithOrg | null> {
  if (!isInviteTokenShape(token)) return null;
  const { data, error } = await admin
    .from("invitations")
    .select(INVITATION_COLUMNS)
    .eq("token_hash", hashInviteToken(token))
    .maybeSingle();
  if (error) throw new Error(`invitations okunamadı: ${error.message}`);
  return data ? toInvitation(data as Record<string, unknown>) : null;
}

/** Daveti kayıt için ayırır (koşullu; başka istek son 15 dakikada ayırdıysa false) */
export async function claimInvitation(admin: SupabaseClient, id: string, now: Date): Promise<boolean> {
  const staleClaim = new Date(now.getTime() - INVITE_CLAIM_MINUTES * 60 * 1000).toISOString();
  const { data, error } = await admin
    .from("invitations")
    .update({ claimed_at: now.toISOString() })
    .eq("id", id)
    .is("accepted_at", null)
    .is("revoked_at", null)
    .gt("expires_at", now.toISOString())
    .or(`claimed_at.is.null,claimed_at.lt.${staleClaim}`)
    .select("id");
  if (error) throw new Error(`davet ayrılamadı: ${error.message}`);
  return Array.isArray(data) && data.length === 1;
}

/** Üyelik yazar ve daveti kullanılmış işaretler. Kullanıcı başka kuruma üyeyse alreadyMember. */
export async function acceptInvitation(
  admin: SupabaseClient,
  invitation: InvitationRow,
  userId: string,
  now: Date,
): Promise<{ ok: true } | { ok: false; error: "alreadyMember" | "used" | "failed" }> {
  const member = await admin.from("organization_members").insert({ org_id: invitation.org_id, user_id: userId, role: invitation.role });
  if (member.error) return { ok: false, error: member.error.code === "23505" ? "alreadyMember" : "failed" };
  const { data, error } = await admin
    .from("invitations")
    .update({ accepted_at: now.toISOString() })
    .eq("id", invitation.id)
    .is("accepted_at", null)
    .select("id");
  if (error || !Array.isArray(data) || data.length !== 1) {
    // Başka bir istek aynı anda kullandı: üyeliği geri al (tek kullanımlık)
    await admin.from("organization_members").delete().eq("org_id", invitation.org_id).eq("user_id", userId);
    return { ok: false, error: error ? "failed" : "used" };
  }
  return { ok: true };
}

export type InviteSignup = { token: string; name: string; email: string; password: string; locale: string };

/** Davetle yeni hesap (adımlar dosya başında). Başarılıysa yeni kullanıcının id'si. */
export async function registerWithInvite(
  admin: SupabaseClient,
  input: InviteSignup,
  now = new Date(),
): Promise<{ ok: true; userId: string; orgName: string } | { ok: false; error: InviteError }> {
  const invitation = await findInvitation(admin, input.token);
  const check = checkInvitation(invitation, now, input.email);
  if (!check.ok) return check;
  const inv = invitation as InvitationWithOrg;
  if (!(await claimInvitation(admin, inv.id, now))) return { ok: false, error: "used" };

  const created = await admin.auth.admin.createUser({
    email: normalizeEmail(input.email),
    password: input.password,
    email_confirm: true,
    // Veritabanındaki trigger bunları profiles tablosuna yazar (normal kayıtla aynı)
    user_metadata: { name: input.name, locale: input.locale },
  });
  if (created.error || !created.data.user) {
    const code = (created.error as { code?: string } | null)?.code;
    return { ok: false, error: code === "email_exists" || code === "user_already_exists" ? "emailExists" : "failed" };
  }
  const userId = created.data.user.id;
  const accepted = await acceptInvitation(admin, inv, userId, now);
  if (!accepted.ok) {
    await admin.auth.admin.deleteUser(userId);
    return { ok: false, error: accepted.error };
  }
  return { ok: true, userId, orgName: inv.org_name };
}

/** Giriş yapmış mevcut kullanıcı daveti kabul eder (e-postası davettekiyle aynı olmalı) */
export async function joinWithInvite(
  admin: SupabaseClient,
  token: string,
  user: { id: string; email: string | null },
  now = new Date(),
): Promise<{ ok: true; orgName: string } | { ok: false; error: InviteError }> {
  const invitation = await findInvitation(admin, token);
  const check = checkInvitation(invitation, now, user.email ?? "");
  if (!check.ok) return check;
  const inv = invitation as InvitationWithOrg;
  const accepted = await acceptInvitation(admin, inv, user.id, now);
  return accepted.ok ? { ok: true, orgName: inv.org_name } : accepted;
}
