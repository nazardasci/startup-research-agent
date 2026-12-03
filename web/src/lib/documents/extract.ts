import mammoth from "mammoth";
import { extractText, getDocumentProxy } from "unpdf";
import { MAX_DOCUMENT_BYTES, type ExtractError } from "./types.ts";

// Yüklenen başvuru belgesinden düz metin çıkarır (sunucuda, sadece bellekte).
// Dosya hiçbir yere yazılmaz: Storage'a, diske ya da veritabanına gitmez;
// istek bitince bellekten atılır.
//
//   PDF  -> unpdf (pdf.js'in sunucusuz sürümü; Vercel'de çalışır)
//   DOCX -> mammoth (sadece ham metin)
//   TXT  -> UTF-8 (BOM'lu UTF-16 da okunur)
//
// Tür, uzantıya ve dosyanın ilk baytlarına bakılarak belirlenir (tarayıcının
// gönderdiği MIME tipine güvenilmez). Taranmış (görüntü) PDF'lerde metin
// olmadığı için "noPdfText" döner; OCR yapılmaz.

export { MAX_DOCUMENT_BYTES };

/** Metin bundan kısaysa (boşluklar hariç) okunabilir metin yok sayılır. */
export const MIN_TEXT_CHARS = 20;

export const DOCUMENT_KINDS = ["pdf", "docx", "txt"] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

/** Hata kodları IdeaDocument.errors.* çeviri anahtarlarıdır (lib/documents/types.ts). */
export type { ExtractError };

export type ExtractResult = { ok: true; kind: DocumentKind; text: string } | { ok: false; error: ExtractError };

const startsWith = (bytes: Uint8Array, signature: number[]) => signature.every((byte, i) => bytes[i] === byte);
const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
const ZIP_MAGIC = [0x50, 0x4b, 0x03, 0x04]; // PK.. (DOCX bir zip arşividir)

/** Uzantı + imza. Uyuşmazsa (ör. .pdf uzantılı zip) null. */
export function detectKind(fileName: string, bytes: Uint8Array): DocumentKind | null {
  const extension = fileName.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1];
  if (extension === "pdf") return startsWith(bytes, PDF_MAGIC) ? "pdf" : null;
  if (extension === "docx") return startsWith(bytes, ZIP_MAGIC) ? "docx" : null;
  if (extension === "txt") return startsWith(bytes, PDF_MAGIC) || startsWith(bytes, ZIP_MAGIC) ? null : "txt";
  return null;
}

function decodeText(bytes: Uint8Array): string {
  if (startsWith(bytes, [0xff, 0xfe])) return new TextDecoder("utf-16le").decode(bytes);
  if (startsWith(bytes, [0xfe, 0xff])) return new TextDecoder("utf-16be").decode(bytes);
  // TextDecoder UTF-8 BOM'u kendisi atar; bozuk baytlar \ufffd olur
  return new TextDecoder("utf-8").decode(bytes);
}

/** Kontrol karakterlerini atar, boşlukları sadeleştirir (satır sonları korunur). */
export function normalizeText(text: string): string {
  return text
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\ufffd]/g, "")
    // Sıfır genişlikli karakterler (PDF'lerde bitişik harfleri ayırmak için de kullanılır)
    .replace(/[\u200b-\u200d\u2060\ufeff\u00ad]/g, "")
    .replace(/[ \t\u00a0]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

async function pdfText(bytes: Uint8Array): Promise<string> {
  // pdf.js veriyi devralır (transfer); çağıranın baytları bozulmasın diye kopya
  const pdf = await getDocumentProxy(new Uint8Array(bytes));
  try {
    const { text } = await extractText(pdf, { mergePages: false });
    return text.join("\n\n");
  } finally {
    // Belleği hemen bırak (pdf.js'te destroy belgede değil yükleme görevinde)
    await pdf.loadingTask.destroy().catch(() => {});
  }
}

async function docxText(bytes: Uint8Array): Promise<string> {
  const { value } = await mammoth.extractRawText({ buffer: Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength) });
  return value;
}

/** Belgeden metin çıkarır. Boyut sınırı çağırandan bağımsız olarak burada da uygulanır. */
export async function extractDocumentText(fileName: string, bytes: Uint8Array): Promise<ExtractResult> {
  if (bytes.byteLength === 0) return { ok: false, error: "empty" };
  if (bytes.byteLength > MAX_DOCUMENT_BYTES) return { ok: false, error: "tooLarge" };
  const kind = detectKind(fileName, bytes);
  if (!kind) return { ok: false, error: "unsupportedType" };

  let raw: string;
  try {
    raw = kind === "pdf" ? await pdfText(bytes) : kind === "docx" ? await docxText(bytes) : decodeText(bytes);
  } catch {
    // Bozuk ya da şifreli dosya. Ayrıntı (dosya içeriği) loglanmaz.
    return { ok: false, error: "unreadable" };
  }

  const text = normalizeText(raw);
  if (text.replace(/\s/g, "").length < MIN_TEXT_CHARS) return { ok: false, error: kind === "pdf" ? "noPdfText" : "noText" };
  return { ok: true, kind, text };
}
