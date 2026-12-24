import type { SupabaseClient } from "@supabase/supabase-js";
import { countOrgUsage, startOfUtcMonthIso, type OrgJob, type OrgLimits, type OrgUsage } from "./org-quota.ts";

// Kurum üyeliği ve aylık kullanım okumaları (service role istemcisiyle; çağıran oturumu ve
// yetkiyi önce doğrular). Saf modül (server-only import etmez): testte sahte istemciyle denenir.
// Migration (20261224000002) uygulanmadan önce tablolar yoktur: üyelik "yok" sayılır, log'a
// "migration 20261224000002 uygulanmalı" düşer; bugünkü davranış aynen sürer.

export const ORGS_MIGRATION = "20261224000002";

type DbError = { code?: string | null; message?: string | null } | null | undefined;

/** Tablo / sütun / ilişki yok (migration uygulanmamış) */
export const isMissingSchema = (error: DbError) =>
  ["42P01", "42703", "PGRST200", "PGRST204", "PGRST205"].includes(error?.code ?? "");

export const missingOrgsNote = (label: string) =>
  `[${label}] kurum tabloları yok; kurumsuz sayıldı (migration ${ORGS_MIGRATION} uygulanmalı)`;

export const ORG_COLUMNS =
  "id, name, market_region, monthly_scan_quota, monthly_deep_quota, monthly_doc_quota, monthly_budget_usd, claude_enabled";

export type Membership = { role: "owner" | "member"; org: OrgLimits };

export function toOrg(row: Record<string, unknown>): OrgLimits {
  return {
    id: String(row.id),
    name: String(row.name ?? ""),
    market_region: row.market_region === "TR" ? "TR" : "US",
    monthly_scan_quota: Number(row.monthly_scan_quota) || 0,
    monthly_deep_quota: Number(row.monthly_deep_quota) || 0,
    monthly_doc_quota: Number(row.monthly_doc_quota) || 0,
    monthly_budget_usd: Number(row.monthly_budget_usd) || 0,
    claude_enabled: row.claude_enabled === true,
  };
}

const one = <T>(value: T | T[] | null | undefined): T | null => (Array.isArray(value) ? (value[0] ?? null) : (value ?? null));

/** Kullanıcının kurumu (en fazla bir); yoksa ya da tablo yoksa null. Diğer hatalar fırlatılır. */
export async function loadMembership(
  admin: SupabaseClient,
  userId: string,
  warn: (message: string) => void = console.warn,
): Promise<Membership | null> {
  const { data, error } = await admin
    .from("organization_members")
    .select(`role, organizations ( ${ORG_COLUMNS} )`)
    .eq("user_id", userId)
    .maybeSingle();
  if (error) {
    if (isMissingSchema(error)) {
      warn(missingOrgsNote("orgs"));
      return null;
    }
    throw new Error(`organization_members okunamadı: ${error.message}`);
  }
  const org = one((data as { organizations?: unknown } | null)?.organizations as Record<string, unknown> | Record<string, unknown>[] | null);
  if (!data || !org) return null;
  return { role: (data as { role: string }).role === "owner" ? "owner" : "member", org: toOrg(org) };
}

/** Kurumun bu ayki (UTC) kullanımı: işler (adet + harcama) ve toplu belge fikirleri */
export async function loadOrgUsage(admin: SupabaseClient, orgId: string, now: Date): Promise<OrgUsage> {
  const since = startOfUtcMonthIso(now);
  const [jobs, docs] = await Promise.all([
    admin
      .from("jobs")
      .select("type, status, created_at, spent_usd, idea_versions!inner ( ideas!inner ( org_id ) )")
      .eq("idea_versions.ideas.org_id", orgId)
      .gte("created_at", since),
    admin
      .from("ideas")
      .select("id", { count: "exact", head: true })
      .eq("org_id", orgId)
      .not("batch_id", "is", null)
      .gte("created_at", since),
  ]);
  if (jobs.error) throw new Error(`kurum işleri sayılamadı: ${jobs.error.message}`);
  if (docs.error) throw new Error(`kurum belgeleri sayılamadı: ${docs.error.message}`);
  return countOrgUsage((jobs.data as unknown as OrgJob[] | null) ?? [], docs.count ?? 0, now);
}
