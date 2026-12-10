import { describeError, MAX_SUMMARY_FIELD_CHARS, prescreenDocument, type Prescreen } from "@sra/agents";
import { IdeaStageSchema } from "@sra/shared";
import { z } from "zod";
import { buildBatchDefinition } from "@/lib/batches/definition";
import { authorizeBatchRequest, batchFail, batchModel, ensureBatchRoom, loadOwnBatch, readDocumentForm } from "@/lib/batches/server";
import type { BatchPrescreenResponse } from "@/lib/batches/types";
import { createAdminClient } from "@/lib/supabase/admin";

// POST /api/batches/[id]/prescreen: toplu yüklemenin 2. isteği (dosya başına).
// Gövde: multipart/form-data { file, locale, summary } (summary: 1. isteğin
// özeti, JSON). Dosya saklanmadığı için tarayıcı aynı dosyayı tekrar gönderir;
// metin yine SADECE bellekte çıkarılır.
//
//   1. Erişim (SRA_BATCH_USER_IDS, değilse 403), grubun sahipliği (RLS), 10 belge sınırı.
//   2. Ön eleme: TEK model çağrısı, sadece belge metnine dayalı (prescreenDocument).
//      Toplam puanı kod hesaplar (computeScore). Kaynaklı DEĞİLDİR.
//   3. Soru-cevap yok: tarama tanımı özetten + ön elemenin çıkardığı alanlardan
//      kurulur; belgede olmayan alan "Belgede belirtilmemiş" (lib/batches/definition.ts).
//   4. Kayıtlar: ideas (kullanıcının oturumuyla) -> batch_id, prescreen, kaynak
//      (service role; kullanıcının bu sütunlara yazma izni yok) -> idea_versions
//      (kullanıcının oturumuyla, version_no = 1). İş (job) AÇILMAZ: kaynaklı
//      tarama, grup sayfasında seçilen fikirler için ayrıca başlatılır.

export const maxDuration = 300;

const field = z.string().max(MAX_SUMMARY_FIELD_CHARS).nullable();
const SummarySchema = z.object({
  title: z.string().max(200).nullable(),
  problem: field,
  target_customer: field,
  solution: field,
  revenue_model: field,
  team: field,
  stage: IdeaStageSchema.nullable(),
});

export async function POST(request: Request, ctx: RouteContext<"/api/batches/[id]/prescreen">) {
  const auth = await authorizeBatchRequest(request);
  if (auth instanceof Response) return auth;
  const { id: batchId } = await ctx.params;
  const batch = await loadOwnBatch(auth.supabase, batchId);
  if (batch instanceof Response) return batch;
  const full = await ensureBatchRoom(auth.supabase, batch.id);
  if (full) return full;

  const document = await readDocumentForm(request);
  if (document instanceof Response) return document;
  let summaryJson: unknown = null;
  try {
    summaryJson = JSON.parse(String(document.form.get("summary") ?? ""));
  } catch {
    return batchFail("invalidInput");
  }
  const summary = SummarySchema.safeParse(summaryJson);
  if (!summary.success) return batchFail("invalidInput");

  let prescreen: Prescreen;
  try {
    prescreen = await prescreenDocument({ text: document.text, locale: document.locale }, { model: batchModel("batch-prescreen") });
  } catch (error) {
    console.error("POST /api/batches/[id]/prescreen failed:", JSON.stringify({ kind: document.kind, ...describeError(error) }));
    return batchFail("prescreenFailed");
  }

  const fallbackTitle = document.fileName.replace(/\.[a-z0-9]+$/i, "") || document.fileName;
  const { definition, missing } = buildBatchDefinition(summary.data, prescreen.definition, document.locale, fallbackTitle);

  const { data: idea, error: ideaError } = await auth.supabase
    .from("ideas")
    .insert({ title: definition.title })
    .select("id")
    .single();
  if (ideaError || !idea) return batchFail("createFailed");

  const admin = createAdminClient();
  // Yarım kayıt kalmasın (kullanıcının silme izni yok; versiyonlar cascade)
  const rollback = () => admin.from("ideas").delete().eq("id", idea.id);

  const { error: markError } = await admin
    .from("ideas")
    .update({
      batch_id: batch.id,
      prescreen: { ...prescreen, missing_fields: missing },
      source: "document",
      source_file_name: document.fileName,
    })
    .eq("id", idea.id);
  if (markError) {
    await rollback();
    console.error(
      "[batches] fikir gruba bağlanamadı",
      markError.code === "PGRST204" ? "(ideas.batch_id/prescreen yok; migration 20261210000001 uygulanmalı)" : markError.code,
    );
    return batchFail("createFailed");
  }

  const { error: versionError } = await auth.supabase
    .from("idea_versions")
    .insert({ idea_id: idea.id, version_no: 1, definition });
  if (versionError) {
    await rollback();
    return batchFail("createFailed");
  }

  return Response.json({ status: "prescreened", ideaId: idea.id as string, prescreen } satisfies BatchPrescreenResponse, {
    status: 201,
  });
}
