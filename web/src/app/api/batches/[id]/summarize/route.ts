import { describeError, summarizeDocument } from "@sra/agents";
import { authorizeBatchRequest, batchFail, batchModel, ensureBatchRoom, loadOwnBatch, readDocumentForm } from "@/lib/batches/server";
import type { BatchSummarizeResponse } from "@/lib/batches/types";

// POST /api/batches/[id]/summarize: toplu yüklemenin 1. isteği (dosya başına).
// Gövde: multipart/form-data { file, locale }. Her dosya AYRI istekle gelir
// (Vercel'in ≈4,5 MB istek gövdesi sınırı; dosya başına en fazla 4 MB).
//
//   1. Erişim: SRA_BATCH_USER_IDS (değilse 403); grup kullanıcının (RLS, değilse 404).
//   2. Grupta en fazla 10 belge (dolu: 409 batchFull).
//   3. Metin SADECE bellekte çıkarılır; dosya Storage'a, diske ya da veritabanına yazılmaz.
//   4. Mevcut belge özeti (summarizeDocument): TEK model çağrısı. İzinli hesaplar
//      için günlük belge sınırı (SRA_DAILY_DOC_LIMIT) uygulanmaz.
// Kayıt açmaz. Ön eleme ve kayıt 2. istekte (prescreen): süre sınırı aşılmasın diye ayrı.

export const maxDuration = 300;

export async function POST(request: Request, ctx: RouteContext<"/api/batches/[id]/summarize">) {
  const auth = await authorizeBatchRequest(request);
  if (auth instanceof Response) return auth;
  const { id: batchId } = await ctx.params;
  const batch = await loadOwnBatch(auth.supabase, batchId);
  if (batch instanceof Response) return batch;
  const full = await ensureBatchRoom(auth.supabase, batch.id);
  if (full) return full;

  const document = await readDocumentForm(request);
  if (document instanceof Response) return document;

  try {
    const result = await summarizeDocument({ text: document.text, locale: document.locale }, { model: batchModel("batch-summarize") });
    if (result.status === "rejected") return batchFail("notAnIdea", { reason: result.reason });
    return Response.json({
      status: "summary",
      summary: result.summary,
      fileName: document.fileName,
      truncated: result.truncated,
    } satisfies BatchSummarizeResponse);
  } catch (error) {
    // Belge metni, dosya adı ve anahtarlar loglanmaz
    console.error("POST /api/batches/[id]/summarize failed:", JSON.stringify({ kind: document.kind, ...describeError(error) }));
    return batchFail("summarizeFailed");
  }
}
