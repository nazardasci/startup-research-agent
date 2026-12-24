import { describeError, prescreenDocument, summarizeDocument, type DocumentSummaryResult, type Prescreen } from "@sra/agents";
import { buildBatchDefinition } from "@/lib/batches/definition";
import { authorizeBatchRequest, batchModel, ensureBatchRoom, ensureOrgDocRoom, loadOwnBatch, readDocumentForm } from "@/lib/batches/server";
import { encodeEvent, type BatchDocumentEvent } from "@/lib/batches/types";
import { createBatchIdeaRecord } from "@/lib/batches/record";
import { createAdminClient } from "@/lib/supabase/admin";

// POST /api/batches/[id]/documents: toplu yüklemede TEK belge (dosya başına bir istek).
// Gövde: multipart/form-data { file, locale }. Her dosya ayrı istekle gelir
// (Vercel'in ≈4,5 MB istek gövdesi sınırı; dosya başına en fazla 4 MB).
//
//   1. Erişim: SRA_BATCH_USER_IDS (değilse 403); grup kullanıcının (RLS, değilse 404);
//      grupta en fazla 10 belge (409). Metin SADECE bellekte çıkarılır; dosya saklanmaz.
//      Bu adımlardaki hatalar normal JSON yanıttır (BatchErrorBody).
//      Ön eleme grubun KRİTER SETİYLE yapılır (evaluation_batches.criteria; null = eski
//      grup, 6 hazır kriter ve eski formül). Set grup açıldıktan sonra değişmez: "Belge
//      ekle" ile gelen belgeler de aynı setle puanlanır.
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
//      "Belgede belirtilmemiş"). Kayıtlar createBatchIdeaRecord ile (lib/batches/record.ts):
//      service role, user_id açık; geçici hatada bir kez yeniden deneme, ayrıntılı log. İş AÇILMAZ.
// İzinli hesaplar için günlük belge sınırı (SRA_DAILY_DOC_LIMIT) uygulanmaz.

export const maxDuration = 300;

export async function POST(request: Request, ctx: RouteContext<"/api/batches/[id]/documents">) {
  const auth = await authorizeBatchRequest(request);
  if (auth instanceof Response) return auth;
  const { id: batchId } = await ctx.params;
  const batch = await loadOwnBatch(auth.supabase, batchId, auth.userId);
  if (batch instanceof Response) return batch;
  const full = await ensureBatchRoom(auth.supabase, batch.id);
  if (full) return full;
  // Kurum üyesi: kurumun aylık toplu belge kotası (model çağrısından önce)
  const docLimit = await ensureOrgDocRoom(auth.userId, auth.membership);
  if (docLimit) return docLimit;

  const document = await readDocumentForm(request);
  if (document instanceof Response) return document;
  const { text, locale, fileName, kind } = document;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (event: BatchDocumentEvent) => controller.enqueue(encodeEvent(event));
      const started = Date.now();
      const timings: Record<string, unknown> = { kind, chars: text.length };
      const summaryModel = await batchModel("document_summary", "batch-summarize", { liteFirst: true, userId: auth.userId });
      const prescreenModel = await batchModel("prescreen", "batch-prescreen", { liteFirst: true, userId: auth.userId });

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
      const prescreenTask = prescreenDocument({ text, locale, criteria: batch.criteria }, { model: prescreenModel.model }).then((result) => {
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

        const saved = await createBatchIdeaRecord(createAdminClient(), {
          userId: auth.userId,
          batchId: batch.id,
          title: definition.title,
          prescreen: { ...prescreen, missing_fields: missing },
          fileName,
          definition,
          marketRegion: batch.market_region,
        });
        timings.recordAttempts = saved.ok ? saved.attempts : saved.failure.attempt;
        if (!saved.ok) return send({ type: "done", status: "error", error: "createFailed" });
        send({ type: "done", status: "prescreened", ideaId: saved.ideaId, prescreen });
      } catch (error) {
        console.error("[batch-documents] beklenmeyen hata:", JSON.stringify({ kind, batchId: batch.id, ...describeError(error) }));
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
