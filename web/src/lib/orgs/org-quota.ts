// Kurum aylık kotası ve bütçesi (saf; test edilir). Kurum üyesi için kişisel GÜNLÜK kota yerine
// bu kurallar uygulanır; kurumsuz kullanıcıda değişiklik yok (lib/ideas/quota.ts).
//
//   Ay = UTC takvim ayı (1. gün 00:00 UTC'den itibaren).
//   Sayılan işler: kurumun fikirlerinin (ideas.org_id) bu ay açılmış, başarısız olmamış işleri.
//   Belge kotası: kurumun bu ay toplu yüklemeyle açılmış fikirleri (batch_id dolu).
//   Bütçe: kurumun bu ayki işlerinin jobs.spent_usd toplamı monthly_budget_usd'ye ulaşınca
//   yeni iş açılmaz. İş başı bütçe ($0.25 / $1) aynen.
//   SRA_QUOTA_BYPASS_USER_IDS hiçbir sınıra takılmaz (değişmedi).

export type OrgLimits = {
  id: string;
  name: string;
  market_region: "TR" | "US";
  monthly_scan_quota: number;
  monthly_deep_quota: number;
  monthly_doc_quota: number;
  monthly_budget_usd: number;
  claude_enabled: boolean;
};

export type OrgUsage = { scan: number; deep: number; doc: number; spentUsd: number };

export type OrgDenied =
  | { error: "orgMonthlyLimit" | "orgMonthlyDeepLimit" | "orgDocLimit"; used: number; limit: number }
  | { error: "orgBudget" };

export type OrgKind = "scan" | "deep" | "doc";

export function startOfUtcMonthIso(now: Date): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1)).toISOString();
}

export function nextUtcMonthIso(now: Date): string {
  return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString();
}

/** count tane yeni `kind` açılabilir mi: önce bütçe (para), sonra adet */
export function evaluateOrgQuota(kind: OrgKind, usage: OrgUsage, org: OrgLimits, count = 1): { ok: true } | ({ ok: false } & OrgDenied) {
  const n = Math.max(1, count);
  if (kind !== "doc" && usage.spentUsd >= org.monthly_budget_usd) return { ok: false, error: "orgBudget" };
  const [used, limit, error] =
    kind === "scan"
      ? [usage.scan, org.monthly_scan_quota, "orgMonthlyLimit" as const]
      : kind === "deep"
        ? [usage.deep, org.monthly_deep_quota, "orgMonthlyDeepLimit" as const]
        : [usage.doc, org.monthly_doc_quota, "orgDocLimit" as const];
  if (used + n > limit) return { ok: false, error, used, limit };
  return { ok: true };
}

export type OrgJob = { type: string; status: string; created_at: string; spent_usd: number | string | null };

/** Bu ayki (UTC) işlerden kurum kullanımı; başarısız işler adet olarak sayılmaz ama harcaması sayılır */
export function countOrgUsage(jobs: readonly OrgJob[], docIdeas: number, now: Date): OrgUsage {
  const start = Date.parse(startOfUtcMonthIso(now));
  const usage: OrgUsage = { scan: 0, deep: 0, doc: docIdeas, spentUsd: 0 };
  for (const job of jobs) {
    if (Date.parse(job.created_at) < start) continue;
    usage.spentUsd += Number(job.spent_usd) || 0;
    if (job.status === "failed") continue;
    if (job.type === "scan") usage.scan++;
    else if (job.type === "deep") usage.deep++;
  }
  usage.spentUsd = Math.round(usage.spentUsd * 10_000) / 10_000;
  return usage;
}

export type OrgRemaining = {
  orgName: string;
  scan: { used: number; limit: number; remaining: number };
  deep: { used: number; limit: number; remaining: number };
  doc: { used: number; limit: number; remaining: number };
  budget: { spentUsd: number; limitUsd: number; remainingUsd: number };
  resetsAt: string;
};

export function orgRemaining(org: OrgLimits, usage: OrgUsage, now: Date): OrgRemaining {
  const of = (used: number, limit: number) => ({ used, limit, remaining: Math.max(0, limit - used) });
  return {
    orgName: org.name,
    scan: of(usage.scan, org.monthly_scan_quota),
    deep: of(usage.deep, org.monthly_deep_quota),
    doc: of(usage.doc, org.monthly_doc_quota),
    budget: {
      spentUsd: usage.spentUsd,
      limitUsd: Number(org.monthly_budget_usd),
      remainingUsd: Math.max(0, Math.round((Number(org.monthly_budget_usd) - usage.spentUsd) * 100) / 100),
    },
    resetsAt: nextUtcMonthIso(now),
  };
}
