"use server";

import { z } from "zod";
import { describeError } from "@sra/agents";
import { getCurrentUser } from "@/lib/auth/user";
import { createClient } from "@/lib/supabase/server";
import { generateShareToken, hashShareToken, shareExpiry, SHARE_DURATIONS } from "@/lib/share/token";

// Paylaşım linkleri (Server Action'lar): kullanıcının kendi oturumuyla çalışır;
// RLS sadece kendi detaylı raporu için oluşturma, görme ve iptale izin verir.
// Token sadece oluşturma yanıtında döner; veritabanında özeti saklanır.

export type ShareLink = {
  id: string;
  createdAt: string;
  expiresAt: string;
  viewCount: number;
};

type ShareError = { status: "error"; error: "unauthorized" | "invalidInput" | "failed" };

const ReportIdSchema = z.uuid();
const CreateSchema = z.object({
  reportId: z.uuid(),
  days: z.union(SHARE_DURATIONS.map((d) => z.literal(d)) as [z.ZodLiteral<1>, z.ZodLiteral<7>, z.ZodLiteral<30>]),
});

/** Aktif (iptal edilmemiş, süresi dolmamış) linkler, yeniden eskiye */
async function activeLinks(reportId: string): Promise<ShareLink[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("report_shares")
    .select("id, created_at, expires_at, view_count")
    .eq("report_id", reportId)
    .is("revoked_at", null)
    .gt("expires_at", new Date().toISOString())
    .order("created_at", { ascending: false })
    .limit(20);
  if (error) throw new Error(`Paylaşımlar okunamadı: ${error.message}`);
  return (data ?? []).map((row) => ({
    id: row.id,
    createdAt: row.created_at,
    expiresAt: row.expires_at,
    viewCount: row.view_count,
  }));
}

export async function listShareLinks(
  reportId: string,
): Promise<{ status: "ok"; links: ShareLink[] } | ShareError> {
  if (!(await getCurrentUser())) return { status: "error", error: "unauthorized" };
  if (!ReportIdSchema.safeParse(reportId).success) return { status: "error", error: "invalidInput" };
  try {
    return { status: "ok", links: await activeLinks(reportId) };
  } catch (error) {
    console.error("[share] list failed:", JSON.stringify(describeError(error)));
    return { status: "error", error: "failed" };
  }
}

export async function createShareLink(payload: {
  reportId: string;
  days: number;
}): Promise<{ status: "ok"; token: string; links: ShareLink[] } | ShareError> {
  if (!(await getCurrentUser())) return { status: "error", error: "unauthorized" };
  const parsed = CreateSchema.safeParse(payload);
  if (!parsed.success) return { status: "error", error: "invalidInput" };
  const { reportId, days } = parsed.data;

  const token = generateShareToken();
  try {
    const supabase = await createClient();
    // user_id varsayılan olarak auth.uid(); RLS raporun sahibini ve türünü (full) kontrol eder
    const { error } = await supabase.from("report_shares").insert({
      report_id: reportId,
      token_hash: hashShareToken(token),
      expires_at: shareExpiry(days).toISOString(),
    });
    if (error) throw new Error(`Paylaşım oluşturulamadı: ${error.message}`);
    return { status: "ok", token, links: await activeLinks(reportId) };
  } catch (error) {
    console.error("[share] create failed:", JSON.stringify(describeError(error)));
    return { status: "error", error: "failed" };
  }
}

export async function revokeShareLink(payload: {
  reportId: string;
  shareId: string;
}): Promise<{ status: "ok"; links: ShareLink[] } | ShareError> {
  if (!(await getCurrentUser())) return { status: "error", error: "unauthorized" };
  if (!ReportIdSchema.safeParse(payload.reportId).success || !ReportIdSchema.safeParse(payload.shareId).success) {
    return { status: "error", error: "invalidInput" };
  }
  try {
    const supabase = await createClient();
    const { error } = await supabase
      .from("report_shares")
      .update({ revoked_at: new Date().toISOString() })
      .eq("id", payload.shareId)
      .eq("report_id", payload.reportId);
    if (error) throw new Error(`Paylaşım iptal edilemedi: ${error.message}`);
    return { status: "ok", links: await activeLinks(payload.reportId) };
  } catch (error) {
    console.error("[share] revoke failed:", JSON.stringify(describeError(error)));
    return { status: "error", error: "failed" };
  }
}
