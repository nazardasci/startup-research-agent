import type { Prescreen } from "@sra/agents";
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
  /** Sadece tarayıcı: ağ hatası, akış "done" olmadan bitti ya da JSON olmayan sunucu hatası */
  "connectionLost",
  "emptySelection",
  "tooMany",
  "duplicate",
  "alreadyScanned",
  "globalLimit",
  "scanFailed",
  /** Kurumun aylık tarama kotası ya da bütçesi doldu */
  "orgLimit",
  /** Kurumun aylık toplu belge kotası doldu */
  "orgDocLimit",
] as const;
export type BatchError = (typeof BATCH_ERRORS)[number];

export type BatchErrorBody = { status: "error"; error: BatchError; reason?: string; max?: number };

/** POST /api/batches */
export type CreateBatchResponse = { status: "created"; id: string } | BatchErrorBody;

/**
 * POST /api/batches/[id]/documents yanıt akışının (NDJSON, satır başına bir JSON)
 * olayları. Okuma öncesi hatalar (erişim, boyut, tür...) akış değil, normal
 * JSON yanıttır (BatchErrorBody).
 */
export type BatchDocumentEvent =
  | { type: "summarized" }
  | { type: "done"; status: "prescreened"; ideaId: string; prescreen: Prescreen }
  | { type: "done"; status: "error"; error: BatchError; reason?: string };

const encoder = new TextEncoder();
export const encodeEvent = (event: BatchDocumentEvent) => encoder.encode(`${JSON.stringify(event)}\n`);

/**
 * Akışı okur; her olayda onEvent çağrılır. Son olay ("done") döner; akış
 * "done" olmadan biterse (bağlantı koptu, süre aşıldı) null.
 */
export async function readEvents(
  body: ReadableStream<Uint8Array>,
  onEvent: (event: BatchDocumentEvent) => void,
): Promise<Extract<BatchDocumentEvent, { type: "done" }> | null> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let last: Extract<BatchDocumentEvent, { type: "done" }> | null = null;
  const handle = (line: string) => {
    if (!line.trim()) return;
    let event: BatchDocumentEvent;
    try {
      event = JSON.parse(line) as BatchDocumentEvent;
    } catch {
      return;
    }
    onEvent(event);
    if (event.type === "done") last = event;
  };
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop() ?? "";
    lines.forEach(handle);
  }
  handle(buffer + decoder.decode());
  return last;
}

/** POST /api/batches/[id]/scan */
export type BatchScanResponse = { status: "queued"; ideaIds: string[] } | BatchErrorBody;
