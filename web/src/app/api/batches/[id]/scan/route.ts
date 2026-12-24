import { describeError } from "@sra/agents";
import { z } from "zod";
import { getScanCandidates } from "@/lib/batches/queries";
import { authorizeBatchRequest, batchFail, loadOwnBatch } from "@/lib/batches/server";
import { checkSelection } from "@/lib/batches/table";
import type { BatchScanResponse } from "@/lib/batches/types";
import { checkDailyQuota, insertJob, SCAN_BUDGET_USD } from "@/lib/ideas/jobs";
import { JobLocaleSchema } from "@/lib/ideas/report-language";
import { triggerWorker } from "@/lib/server/trigger-worker";
import { createAdminClient } from "@/lib/supabase/admin";

// POST /api/batches/[id]/scan: seçilen fikirler (en fazla 5) için kaynaklı ön
// tarama { ideaIds, locale? }. Mevcut yol: her fikrin son versiyonuna bir "scan"
// işi (insertJob, budget SCAN_BUDGET_USD); sonra worker BİR kez tetiklenir.
//
//   - Erişim: SRA_BATCH_USER_IDS (değilse 403). Fikirler bu gruptaki ve kullanıcının
//     kendi fikirleri olmalı (RLS + batch_id; değilse 404).
//   - Zaten taranmış / kararı verilmiş fikir: 409 alreadyScanned (hiçbir iş açılmaz).
//   - Kullanıcının günlük tarama sınırı bu toplu işlerde uygulanmaz (skipUserQuota);
//     tüm sistemin günlük iş sınırı (SRA_GLOBAL_DAILY_JOB_LIMIT) UYGULANIR: seçilen
//     fikirlerin hepsine yer yoksa hiçbiri açılmaz (429 globalLimit). Her işin bütçe
//     sınırı (CLAUDE.md kural 4) aynen geçerlidir.
//   - İşler sırayla eklenir (her ekleme öncekileri sayar). Biri açılamazsa bu
//     istekte açılanlar geri alınır (hepsi ya da hiçbiri).

const BodySchema = z.object({ ideaIds: z.array(z.uuid()).max(50), locale: JobLocaleSchema });

/** Kota reddi -> grup hatası: global sınır, kurum kotası / bütçesi, diğerleri tarama hatası */
function batchQuotaError(error: string): "globalLimit" | "orgLimit" | "scanFailed" {
  if (error === "globalLimit") return "globalLimit";
  return error.startsWith("org") ? "orgLimit" : "scanFailed";
}

export async function POST(request: Request, ctx: RouteContext<"/api/batches/[id]/scan">) {
  const auth = await authorizeBatchRequest(request);
  if (auth instanceof Response) return auth;
  const { id: batchId } = await ctx.params;
  const batch = await loadOwnBatch(auth.supabase, batchId, auth.userId);
  if (batch instanceof Response) return batch;

  const parsed = BodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return batchFail("invalidInput");
  const selection = checkSelection(parsed.data.ideaIds);
  if (!selection.ok) return batchFail(selection.error);

  try {
    const candidates = await getScanCandidates(auth.supabase, batch.id, selection.ideaIds);
    if (candidates.length !== selection.ideaIds.length) return batchFail("notFound");
    if (candidates.some((c) => c.hasScan || c.status !== "draft")) return batchFail("alreadyScanned");

    // Rapor dili: istekteki dil, yoksa profildeki varsayılan. Kullanıcı sınırı atlanır,
    // global sınırda seçilen fikirlerin HEPSİNE yer olmalı.
    const quota = await checkDailyQuota(auth.supabase, auth.userId, "scan", parsed.data.locale, undefined, {
      skipUserQuota: true,
      jobCount: candidates.length,
    });
    if (!quota.ok) return batchFail(batchQuotaError(quota.error));

    const admin = createAdminClient();
    const approvedAt = new Date().toISOString();
    let failure: "globalLimit" | "orgLimit" | "scanFailed" | null = null;
    for (const candidate of candidates) {
      const [{ error: approveError }, { error: jobError, denied }] = await Promise.all([
        admin.from("idea_versions").update({ approved_at: approvedAt }).eq("id", candidate.versionId),
        insertJob(
          admin,
          { idea_version_id: candidate.versionId, type: "scan", budget_usd: SCAN_BUDGET_USD },
          quota.reportLanguage,
          auth.userId,
          { skipUserQuota: true, triggerWorker: false },
        ),
      ]);
      if (approveError || jobError) {
        // Ön kontrolden sonra başka kullanıcıların işleriyle global sınır dolduysa
        failure = denied ? batchQuotaError(denied.error) : "scanFailed";
        break;
      }
    }

    if (failure) {
      // Hepsi ya da hiçbiri: bu istekte açılan kuyruktaki işleri ve onayları geri al
      await Promise.all(
        candidates.map((c) =>
          Promise.all([
            admin.from("jobs").delete().eq("idea_version_id", c.versionId).eq("type", "scan").eq("status", "queued"),
            admin.from("idea_versions").update({ approved_at: null }).eq("id", c.versionId),
          ]),
        ),
      );
      return batchFail(failure);
    }

    triggerWorker();
    return Response.json({ status: "queued", ideaIds: candidates.map((c) => c.ideaId) } satisfies BatchScanResponse, {
      status: 201,
    });
  } catch (error) {
    console.error("POST /api/batches/[id]/scan failed:", JSON.stringify(describeError(error)));
    return batchFail("scanFailed");
  }
}
