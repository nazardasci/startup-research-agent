import "server-only";
import { createRequestClient } from "@/lib/supabase/request";
import { createAdminClient } from "@/lib/supabase/admin";
import { adminGate } from "./admin-gate";
import { invitationStatus, type InvitationRow } from "./invite-token";
import { isMissingSchema, loadOrgUsage, ORG_COLUMNS, ORGS_MIGRATION, toOrg } from "./membership";
import type { OrgLimits, OrgUsage } from "./org-quota";
import { adminLimiter } from "./rate-limit";

// Yönetim: SRA_ADMIN_USER_IDS'teki hesaplar. Tüm okuma / yazma service role ile, yönetici
// kontrolünden SONRA. Yönetici olmayana uçlar 404 döner.

/** Route Handler başında: yönetici değilse 404, hız sınırı aşıldıysa 429 yanıtı */
export async function requireAdminRequest(request: Request): Promise<{ userId: string } | Response> {
  const { userId } = await createRequestClient(request);
  const gate = adminGate(userId, process.env, adminLimiter);
  if (!gate.ok) return Response.json({ error: gate.status === 404 ? "notFound" : "rateLimited" }, { status: gate.status });
  return { userId: gate.userId };
}

export type AdminMember = { userId: string; email: string | null; name: string | null; role: "owner" | "member"; createdAt: string };
export type AdminInvitation = InvitationRow & { status: ReturnType<typeof invitationStatus>; created_at: string };
export type AdminOrg = OrgLimits & {
  created_at: string;
  members: AdminMember[];
  invitations: AdminInvitation[];
  usage: OrgUsage | null;
};

/** Yönetim sayfası verisi; kurum tabloları yoksa { missing: true } */
export async function loadAdminOrgs(now = new Date()): Promise<{ missing: true } | { missing: false; orgs: AdminOrg[] }> {
  const admin = createAdminClient();
  const [orgs, members, invitations] = await Promise.all([
    admin.from("organizations").select(`${ORG_COLUMNS}, created_at`).order("created_at"),
    admin.from("organization_members").select("org_id, user_id, role, created_at").order("created_at"),
    admin
      .from("invitations")
      .select("id, org_id, email, role, expires_at, accepted_at, revoked_at, created_at")
      .order("created_at", { ascending: false }),
  ]);
  for (const result of [orgs, members, invitations]) {
    if (result.error && isMissingSchema(result.error)) {
      console.warn(`[admin] kurum tabloları yok (migration ${ORGS_MIGRATION} uygulanmalı)`);
      return { missing: true };
    }
    if (result.error) throw new Error(`yönetim verisi okunamadı: ${result.error.message}`);
  }
  const memberRows = (members.data ?? []) as { org_id: string; user_id: string; role: string; created_at: string }[];
  const ids = [...new Set(memberRows.map((m) => m.user_id))];
  const [names, emails] = await Promise.all([
    ids.length ? admin.from("profiles").select("id, name").in("id", ids) : Promise.resolve({ data: [] as { id: string; name: string | null }[] }),
    // E-posta sadece auth.users'ta (kişisel veri olarak tek saklanan alan); üye başına okunur
    Promise.all(ids.map(async (id) => [id, (await admin.auth.admin.getUserById(id)).data.user?.email ?? null] as const)),
  ]);
  const nameOf = new Map(((names.data ?? []) as { id: string; name: string | null }[]).map((p) => [p.id, p.name]));
  const emailOf = new Map(emails);

  const rows = (orgs.data ?? []) as Record<string, unknown>[];
  const result = await Promise.all(
    rows.map(async (row): Promise<AdminOrg> => {
      const org = toOrg(row);
      let usage: OrgUsage | null = null;
      try {
        usage = await loadOrgUsage(admin, org.id, now);
      } catch (error) {
        console.error("[admin] kurum kullanımı okunamadı:", error instanceof Error ? error.message : String(error));
      }
      return {
        ...org,
        created_at: String(row.created_at),
        usage,
        members: memberRows
          .filter((m) => m.org_id === org.id)
          .map((m) => ({
            userId: m.user_id,
            email: emailOf.get(m.user_id) ?? null,
            name: nameOf.get(m.user_id) ?? null,
            role: m.role === "owner" ? "owner" : "member",
            createdAt: m.created_at,
          })),
        invitations: ((invitations.data ?? []) as (InvitationRow & { created_at: string })[])
          .filter((i) => i.org_id === org.id)
          .map((i) => ({ ...i, status: invitationStatus(i, now) })),
      };
    }),
  );
  return { missing: false, orgs: result };
}

/** Davet linki (token sadece burada, bir kez görünür; veritabanında özeti var) */
export function inviteLink(request: Request, locale: string, token: string): string {
  const origin = request.headers.get("origin") ?? new URL(request.url).origin;
  return `${origin}/${locale === "en" ? "en" : "tr"}/invite/${token}`;
}
