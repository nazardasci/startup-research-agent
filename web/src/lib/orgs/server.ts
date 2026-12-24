import "server-only";
import { cache } from "react";
import { createAdminClient } from "@/lib/supabase/admin";
import { loadMembership, loadOrgUsage, type Membership } from "./membership";
import { orgRemaining, type OrgRemaining } from "./org-quota";

// Oturum kullanıcısının kurumu (service role ile; oturum çağıranda doğrulanmış olmalı).
// Okunamazsa (beklenmeyen hata) null: bugünkü davranış (kurumsuz) sürer, hata loglanır.

// React cache(): aynı istekte menü, kota ve sayfa aynı üyeliği bir kez okur
export const membershipOf = cache(async (userId: string | null | undefined): Promise<Membership | null> => {
  if (!userId) return null;
  try {
    return await loadMembership(createAdminClient(), userId);
  } catch (error) {
    console.error("[orgs] üyelik okunamadı:", error instanceof Error ? error.message : String(error));
    return null;
  }
});

/** Ayarlar ve GET /api/quota: kurumun bu ay kalan hakları */
export async function orgQuotaView(membership: Membership | null, now = new Date()): Promise<OrgRemaining | null> {
  if (!membership) return null;
  try {
    return orgRemaining(membership.org, await loadOrgUsage(createAdminClient(), membership.org.id, now), now);
  } catch (error) {
    console.error("[orgs] kurum kullanımı okunamadı:", error instanceof Error ? error.message : String(error));
    return null;
  }
}
