import { describeError, getTaskModel, summarizeDocument } from "@sra/agents";
import { modelEnvForUser } from "@/lib/server/llm";
import { ReportLanguageSchema } from "@sra/shared";
import { z } from "zod";
import { docQuotaConfigFromEnv, reserveDocQuota } from "@/lib/documents/doc-quota";
import { extractDocumentText, MAX_DOCUMENT_BYTES } from "@/lib/documents/extract";
import { cleanFileName, type DocumentError, type DocumentSummaryResponse } from "@/lib/documents/types";
import { docUsageStore } from "@/lib/documents/usage-store";
import { createRequestClient } from "@/lib/supabase/request";

// POST /api/ideas/document: başvuru belgesinden (PDF / DOCX / TXT, en fazla
// 4 MB) fikir özeti çıkarır. Gövde: multipart/form-data { file, locale }.
//
//   1. Metin sunucuda, SADECE bellekte çıkarılır (lib/documents/extract.ts).
//      Dosya Storage'a, diske ya da veritabanına yazılmaz; istek bitince atılır.
//   2. Günlük belge sınırı (SRA_DAILY_DOC_LIMIT, varsayılan 10; muaflar:
//      SRA_QUOTA_BYPASS_USER_IDS). Tarama kotasından düşmez.
//   3. Ana ajan zinciriyle TEK model çağrısı (summarizeDocument). Tarama
//      başlatmaz, iş açmaz, fikir kaydı oluşturmaz.
//
// Kullanıcı özeti düzenleyip onaylayınca normal akış sürer: tanım adımı
// (sorular) -> POST /api/ideas (tarama kotası orada kontrol edilir).
// Yanıt: DocumentSummaryResponse (lib/documents/types.ts).

export const maxDuration = 300;

/** Çok parçalı gövdenin dosya dışındaki payı (sınır satırları, locale alanı) */
const MULTIPART_OVERHEAD_BYTES = 64 * 1024;
/** Kullanıcı beklerken: zincirdeki tek denemenin süresi (çeviri ile aynı) */
const ATTEMPT_TIMEOUT_MS = 45_000;

const LocaleSchema = z.string().pipe(ReportLanguageSchema);

const STATUS: Record<DocumentError, number> = {
  unauthorized: 401,
  invalidInput: 400,
  empty: 400,
  tooLarge: 413,
  unsupportedType: 415,
  noText: 422,
  noPdfText: 422,
  unreadable: 422,
  dailyDocLimit: 429,
  summarizeFailed: 502,
};

function fail(error: DocumentError, extra: { used?: number; limit?: number } = {}) {
  return Response.json({ status: "error", error, ...extra } satisfies DocumentSummaryResponse, { status: STATUS[error] });
}

export async function POST(request: Request) {
  const { userId } = await createRequestClient(request);
  if (!userId) return fail("unauthorized");

  // Gövdeyi okumadan önce: bildirilen boyut sınırı çok aşıyorsa hemen reddet
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_DOCUMENT_BYTES + MULTIPART_OVERHEAD_BYTES) return fail("tooLarge");

  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  const locale = LocaleSchema.safeParse(form?.get("locale"));
  if (!(file instanceof File) || !locale.success) return fail("invalidInput");
  if (file.size > MAX_DOCUMENT_BYTES) return fail("tooLarge");
  const fileName = cleanFileName(file.name);
  if (!fileName) return fail("invalidInput");

  const extracted = await extractDocumentText(fileName, new Uint8Array(await file.arrayBuffer()));
  if (!extracted.ok) return fail(extracted.error);

  // Metin okunabildiyse hak ayrılır (okunamayan dosya hak yemez)
  const reservation = await reserveDocQuota(docUsageStore(), userId, docQuotaConfigFromEnv(process.env));
  if (!reservation.ok) {
    return reservation.error === "dailyDocLimit"
      ? fail("dailyDocLimit", { used: reservation.used, limit: reservation.limit })
      : fail("summarizeFailed");
  }

  // Claude (sadece izinli hesaplar) seçiliyse FAST (Haiku); legacy'de ana zincir (MODEL_TASKS)
  const model = getTaskModel(
    "document_summary",
    await modelEnvForUser(userId, "document"),
    {
      onFallback: (e, from, to) =>
        console.warn("[document] model yedeğe geçti", JSON.stringify({ from: from.modelId, to: to.modelId, error: describeError(e).message.slice(0, 160) })),
    },
    { attemptTimeoutMs: ATTEMPT_TIMEOUT_MS },
  );

  try {
    const result = await summarizeDocument({ text: extracted.text, locale: locale.data }, { model });
    if (result.status === "rejected") return Response.json(result satisfies DocumentSummaryResponse);
    return Response.json({ ...result, fileName } satisfies DocumentSummaryResponse);
  } catch (error) {
    await reservation.release();
    // Belge metni, dosya adı ve anahtarlar loglanmaz (bkz. agents/src/errors.ts)
    console.error("POST /api/ideas/document failed:", JSON.stringify({ kind: extracted.kind, ...describeError(error) }));
    return fail("summarizeFailed");
  }
}
