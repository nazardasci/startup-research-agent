import type { DocumentSummary } from "@sra/agents";

// POST /api/ideas/document: sınırlar ve yanıt biçimi. Tarayıcıda da kullanılır;
// bu yüzden sunucu kütüphanesi (unpdf, mammoth) import etmez.
// Hata kodları IdeaDocument.errors.* çeviri anahtarlarıdır.

// 4 MB: Vercel'in istek gövdesi sınırının (≈4,5 MB) altında kalsın; daha büyük
// dosya sunucuya hiç ulaşmadan reddedilirdi.
export const MAX_DOCUMENT_BYTES = 4 * 1024 * 1024;

export const DOCUMENT_EXTENSIONS = ["pdf", "docx", "txt"] as const;

/** Dosya seçicinin accept değeri */
export const DOCUMENT_ACCEPT =
  ".pdf,.docx,.txt,application/pdf,application/vnd.openxmlformats-officedocument.wordprocessingml.document,text/plain";

/** Dosya adının uzantısı destekleniyor mu (asıl kontrol sunucuda: uzantı + imza) */
export const hasDocumentExtension = (name: string) =>
  (DOCUMENT_EXTENSIONS as readonly string[]).includes(name.toLowerCase().match(/\.([a-z0-9]+)$/)?.[1] ?? "");

/** Metin çıkarma hataları. noPdfText: taranmış / metinsiz PDF ("Bu PDF'te okunabilir metin yok."). */
export const EXTRACT_ERRORS = ["empty", "tooLarge", "unsupportedType", "noText", "noPdfText", "unreadable"] as const;
export type ExtractError = (typeof EXTRACT_ERRORS)[number];

export const DOCUMENT_ERRORS = ["unauthorized", "invalidInput", ...EXTRACT_ERRORS, "dailyDocLimit", "summarizeFailed"] as const;
export type DocumentError = (typeof DOCUMENT_ERRORS)[number];

export type DocumentSummaryResponse =
  | { status: "summary"; summary: DocumentSummary; fileName: string; truncated: boolean }
  | { status: "rejected"; reason: string }
  | { status: "error"; error: DocumentError; used?: number; limit?: number };

/** Dosya adı: yol ve kontrol karakterleri atılır, en fazla 255 karakter (ideas.source_file_name). */
export function cleanFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? "";
  return base.replace(/[\x00-\x1f\x7f]/g, "").trim().slice(0, 255);
}
