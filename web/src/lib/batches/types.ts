import type { DocumentSummary, Prescreen } from "@sra/agents";
import { EXTRACT_ERRORS } from "../documents/types.ts";

// Toplu değerlendirme API'lerinin yanıt biçimleri ve hata kodları. Tarayıcıda da
// kullanılır (sadece tip ve sabit). Hata kodları Batches.errors.* çeviri anahtarlarıdır.

export const BATCH_ERRORS = [
  "unauthorized",
  "forbidden",
  "invalidInput",
  "notFound",
  "batchFull",
  ...EXTRACT_ERRORS,
  "notAnIdea",
  "summarizeFailed",
  "prescreenFailed",
  "createFailed",
  "emptySelection",
  "tooMany",
  "duplicate",
  "alreadyScanned",
  "globalLimit",
  "scanFailed",
] as const;
export type BatchError = (typeof BATCH_ERRORS)[number];

export type BatchErrorBody = { status: "error"; error: BatchError; reason?: string; max?: number };

/** POST /api/batches */
export type CreateBatchResponse = { status: "created"; id: string } | BatchErrorBody;

/** POST /api/batches/[id]/summarize (1. istek: oku + özetle) */
export type BatchSummarizeResponse =
  | { status: "summary"; summary: DocumentSummary; fileName: string; truncated: boolean }
  | BatchErrorBody;

/** POST /api/batches/[id]/prescreen (2. istek: oku + ön eleme + kayıt) */
export type BatchPrescreenResponse = { status: "prescreened"; ideaId: string; prescreen: Prescreen } | BatchErrorBody;

/** POST /api/batches/[id]/scan */
export type BatchScanResponse = { status: "queued"; ideaIds: string[] } | BatchErrorBody;
