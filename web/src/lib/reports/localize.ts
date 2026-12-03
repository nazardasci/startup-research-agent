import type { ReportLanguage } from "@sra/shared";
import type { z } from "zod";

// Rapor arayüz dilinde gösterilir: içerik zaten o dildeyse olduğu gibi,
// değilse reports.translations[locale] içindeki önbelleğe alınmış çeviri.
// İkisi de yoksa orijinal döner ve needsTranslation true olur (sayfa
// çeviriyi başlatır: POST /api/reports/[id]/translate).
// Sunucu ve tarayıcı (JobProgress) aynı kuralı kullanır.

/** Raporun gösterildiği dil: web tr/en, mobil ayrıca es/ru */
export type ReportLocale = ReportLanguage;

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

/**
 * Rapor dışı kısa metinlerin önbelleği (fikir başlığı, ajan kartı özetleri):
 * reports.translations[locale].texts = { "orijinal metin": "çeviri" }.
 * Henüz üretilmediyse null. Anahtar orijinal metin olduğu için metin
 * değişirse eski çeviri kendiliğinden kullanılmaz.
 */
export function cachedTexts(translations: unknown, locale: ReportLocale): Record<string, string> | null {
  if (!translations || typeof translations !== "object") return null;
  const entry = (translations as Record<string, unknown>)[locale];
  if (!entry || typeof entry !== "object") return null;
  const texts = (entry as { texts?: unknown }).texts;
  if (!texts || typeof texts !== "object" || Array.isArray(texts)) return null;
  return Object.fromEntries(
    Object.entries(texts).filter((pair): pair is [string, string] => typeof pair[1] === "string"),
  );
}

/** İçerik + kısa metinler; ikisinden biri eksikse needsTranslation true */
export function localizeWithTexts<T extends { language: string }>(
  content: T,
  translations: unknown,
  locale: ReportLocale,
  schema: z.ZodType<T>,
): Localized<T> & { texts: Record<string, string> } {
  const local = localizeContent(content, translations, locale, schema);
  if (content.language === locale) return { ...local, texts: {} };
  const texts = cachedTexts(translations, locale);
  return { ...local, needsTranslation: local.needsTranslation || texts === null, texts: texts ?? {} };
}
