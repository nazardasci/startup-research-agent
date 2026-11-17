import type { z } from "zod";

// Rapor arayüz dilinde gösterilir: içerik zaten o dildeyse olduğu gibi,
// değilse reports.translations[locale] içindeki önbelleğe alınmış çeviri.
// İkisi de yoksa orijinal döner ve needsTranslation true olur (sayfa
// çeviriyi başlatır: POST /api/reports/[id]/translate).
// Sunucu ve tarayıcı (JobProgress) aynı kuralı kullanır.

export type ReportLocale = "tr" | "en";

export type Localized<T> = { content: T; needsTranslation: boolean };

export function localizeContent<T extends { language: string }>(
  content: T,
  translations: unknown,
  locale: ReportLocale,
  schema: z.ZodType<T>,
): Localized<T> {
  if (content.language === locale) return { content, needsTranslation: false };
  const entry =
    translations && typeof translations === "object" ? (translations as Record<string, unknown>)[locale] : undefined;
  const cached = entry && typeof entry === "object" ? (entry as { content?: unknown }).content : undefined;
  const parsed = cached === undefined ? null : schema.safeParse(cached);
  if (parsed?.success && parsed.data.language === locale) return { content: parsed.data, needsTranslation: false };
  return { content, needsTranslation: true };
}

/** reports.pdf_paths[locale] (yoksa null) */
export function pdfPathFor(pdfPaths: unknown, locale: ReportLocale): string | null {
  if (!pdfPaths || typeof pdfPaths !== "object") return null;
  const value = (pdfPaths as Record<string, unknown>)[locale];
  return typeof value === "string" && value ? value : null;
}
