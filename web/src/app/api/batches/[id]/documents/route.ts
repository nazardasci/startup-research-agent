import { describeError, prescreenDocument, summarizeDocument, type DocumentSummaryResult, type Prescreen } from "@sra/agents";
import { buildBatchDefinition } from "@/lib/batches/definition";
import { authorizeBatchRequest, batchModel, ensureBatchRoom, loadOwnBatch, readDocumentForm } from "@/lib/batches/server";
import { encodeEvent, type BatchDocumentEvent } from "@/lib/batches/types";
import { createAdminClient } from "@/lib/supabase/admin";

// POST /api/batches/[id]/documents: toplu yüklemede TEK belge (dosya başına bir istek).
// Gövde: multipart/form-data { file, locale }. Her dosya ayrı istekle gelir
// (Vercel'in ≈4,5 MB istek gövdesi sınırı; dosya başına en fazla 4 MB).
//
//   1. Erişim: SRA_BATCH_USER_IDS (değilse 403); grup kullanıcının (RLS, değilse 404);
//      grupta en fazla 10 belge (409). Metin SADECE bellekte çıkarılır; dosya saklanmaz.
//      Bu adımlardaki hatalar normal JSON yanıttır (BatchErrorBody).
//   2. İki model çağrısı AYNI ANDA (birbirine bağlı değiller, ikisi de belge metnini okur):
//        - özet: mevcut summarizeDocument
//        - ön eleme: prescreenDocument (toplamı kod hesaplar)
//      İkisi de Lite ile başlayan zincirde: Flash'ın ücretsiz katmanı GÜNDE 20 istek
//      (2026-12-10 eval'inde doldu) ve worker'ın raporlarına lazım. Lite ile ön eleme
//      demo belgelerde beklenen bantlara düştü (web/scripts/eval-prescreen.ts).
//      Süre ≈ en yavaş çağrı (eskiden iki istek sırayla, belge başına 1,5-2 dk).
//   3. Yanıt NDJSON akışıdır: özet bitince { type: "summarized" }, sonunda
//      { type: "done", ... }. Tarayıcı "okunuyor / özetlendi / puanlandı" gösterir.
//   4. Soru-cevap yok: tanım özetten + ön elemenin alanlarından kurulur (eksik:
//      "Belgede belirtilmemiş"). Kayıtlar: ideas (kullanıcı oturumu) -> batch_id,
//      prescreen, kaynak (service role) -> idea_versions (kullanıcı oturumu). İş AÇILMAZ.
// İzinli hesaplar için günlük belge sınırı (SRA_DAILY_DOC_LIMIT) uygulanmaz.

export const maxDuration = 300;

export async function POST(request: Request, ctx: RouteContext<"/api/batches/[id]/documents">) {
  const auth = await authorizeBatchRequest(request);
  if (auth instanceof Response) return auth;
  const { id: batchId } = await ctx.params;
  const batch = await loadOwnBatch(auth.supabase, batchId);
  if (batch instanceof Response) return batch;
  const full = await ensureBatchRoom(auth.supabase, batch.id);
  if (full) return full;

  const document = await readDocumentForm(request);
  if (document instanceof Response) return document;
  const { text, locale, fileName, kind } = document;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: BatchDocumentEvent) => controller.enqueue(encodeEvent(event));
      const started = Date.now();
      const timings: Record<string, unknown> = { kind, chars: text.length };
      const summaryModel = batchModel("batch-summarize", { liteFirst: true });
      const prescreenModel = batchModel("batch-prescreen", { liteFirst: true });

      const summaryTask = summarizeDocument({ text, locale }, { model: summaryModel.model }).then(
        (result) => {
          timings.summarizeMs = Date.now() - started;
          timings.summarizeModel = summaryModel.used();
          if (result.status === "summary") send({ type: "summarized" });
          return result;
        },
        (error: unknown) => {
          timings.summarizeMs = Date.now() - started;
          throw error;
        },
      );
      const prescreenTask = prescreenDocument({ text, locale }, { model: prescreenModel.model }).then((result) => {
        timings.prescreenMs = Date.now() - started;
        timings.prescreenModel = prescreenModel.used();
        return result;
      });

      try {
        const [summaryResult, prescreenResult] = await Promise.allSettled([summaryTask, prescreenTask]);
        if (summaryResult.status === "rejected") {
          console.error("[batch-documents] özet başarısız:", JSON.stringify({ kind, ...describeError(summaryResult.reason) }));
          return send({ type: "done", status: "error", error: "summarizeFailed" });
        }
        const summary: DocumentSummaryResult = summaryResult.value;
        if (summary.status === "rejected") return send({ type: "done", status: "error", error: "notAnIdea", reason: summary.reason });
        if (prescreenResult.status === "rejected") {
          console.error("[batch-documents] ön eleme başarısız:", JSON.stringify({ kind, ...describeError(prescreenResult.reason) }));
          return send({ type: "done", status: "error", error: "prescreenFailed" });
        }
        const prescreen: Prescreen = prescreenResult.value;

        const fallbackTitle = fileName.replace(/\.[a-z0-9]+$/i, "") || fileName;
        const { definition, missing } = buildBatchDefinition(summary.summary, prescreen.definition, locale, fallbackTitle);

        const { data: idea, error: ideaError } = await auth.supabase
          .from("ideas")
          .insert({ title: definition.title })
          .select("id")
          .single();
        if (ideaError || !idea) return send({ type: "done", status: "error", error: "createFailed" });

        const admin = createAdminClient();
        // Yarım kayıt kalmasın (kullanıcının silme izni yok; versiyonlar cascade)
        const rollback = () => admin.from("ideas").delete().eq("id", idea.id);
        const { error: markError } = await admin
          .from("ideas")
          .update({
            batch_id: batch.id,
            prescreen: { ...prescreen, missing_fields: missing },
            source: "document",
            source_file_name: fileName,
          })
          .eq("id", idea.id);
        if (markError) {
          await rollback();
          console.error("[batch-documents] fikir gruba bağlanamadı", markError.code);
          return send({ type: "done", status: "error", error: "createFailed" });
        }
        const { error: versionError } = await auth.supabase
          .from("idea_versions")
          .insert({ idea_id: idea.id, version_no: 1, definition });
        if (versionError) {
          await rollback();
          return send({ type: "done", status: "error", error: "createFailed" });
        }
        send({ type: "done", status: "prescreened", ideaId: idea.id as string, prescreen });
      } catch (error) {
        console.error("[batch-documents] başarısız:", JSON.stringify({ kind, ...describeError(error) }));
        send({ type: "done", status: "error", error: "createFailed" });
      } finally {
        // Süre ve yanıtı veren model (içerik, dosya adı, anahtar yok): yavaşlık teşhisi için
        console.info("[batch-documents] süre", JSON.stringify({ ...timings, totalMs: Date.now() - started }));
        controller.close();
      }
    },
  });

  return new Response(stream, {
    status: 200,
    headers: { "Content-Type": "application/x-ndjson; charset=utf-8", "Cache-Control": "no-store" },
  });
}
