import { generateText, Output, type LanguageModel } from "ai";
import type { z } from "zod";
import type { ReportLanguage } from "@sra/shared";

// Rapor dili: tüm ajanlar (tarama, ana ajan, ileride derin araştırma) metinleri
// işin dilinde (jobs.report_language = fikrin girildiği arayüz dili) yazar.
//   1. languageInstruction(): her prompta eklenen zorunlu dil talimatı
//   2. detectLanguage(): çıktıdan sonra basit dil kontrolü (sözcük ve harf sayımı)
//   3. generateObjectInLanguage(): çıktı ağırlıkla başka dildeyse aynı modelden
//      bir kez yeniden yazmasını ister

export type ReportLocale = ReportLanguage;

/** Prompt'larda dilin adı (model için İngilizce + kendi adıyla) */
export const LANGUAGE_NAMES: Record<ReportLocale, string> = {
  tr: "Turkish (Türkçe)",
  en: "English",
  es: "Spanish (Español)",
  ru: "Russian (Русский)",
};
const NAME = LANGUAGE_NAMES;

/** Prompta eklenen zorunlu dil talimatı */
export function languageInstruction(locale: ReportLocale): string {
  return (
    `- LANGUAGE (mandatory): write every text field ONLY in ${NAME[locale]}. ` +
    "If the sources or inputs are in another language, translate what you write into this language. " +
    "Do NOT translate proper names, company or product names, program names, URLs or patent numbers."
  );
}

// Sık geçen, iki dilde ayırt edici sözcükler
const TR_WORDS = new Set(
  "ve bir bu için ile da de olarak daha çok gibi olan veya ama ancak en kadar göre sonra üzerinde ise değil var yok bulunmaktadır olduğu edilmektedir mevcut pazar yılında arasında".split(" "),
);
const EN_WORDS = new Set(
  "the and of to for with is are in on that this by as from an be has have it its which or but not more than their there were was can".split(" "),
);
const ES_WORDS = new Set(
  "el la los las del que y un una por con para es son se al lo como más pero sus su según también entre sobre está están hay muy mercado".split(" "),
);
const TR_LETTERS = /[çğıöşüİ]/;
const ES_LETTERS = /[ñáéíóú]/;
const CYRILLIC = /\p{Script=Cyrillic}/u;

export type LanguageGuess = { tr: number; en: number; es: number; ru: number; language: ReportLocale | "unknown" };

/**
 * Metinlerin dilini tahmin eder (ayırt edici sözcükler, özel harfler; Rusça Kiril
 * harflerinden). Kısa metinde ya da açık bir fark yoksa "unknown".
 */
export function detectLanguage(texts: string[]): LanguageGuess {
  const words = texts
    .join(" ")
    .toLocaleLowerCase("tr")
    .split(/[^\p{L}]+/u)
    .filter(Boolean);
  const counts = { tr: 0, en: 0, es: 0, ru: 0 };
  for (const word of words) {
    if (CYRILLIC.test(word)) {
      counts.ru++;
      continue;
    }
    if (TR_WORDS.has(word) || TR_LETTERS.test(word)) counts.tr++;
    if (EN_WORDS.has(word)) counts.en++;
    if (ES_WORDS.has(word) || ES_LETTERS.test(word)) counts.es++;
  }
  const total = counts.tr + counts.en + counts.es + counts.ru;
  if (words.length < 8 || total < 3) return { ...counts, language: "unknown" };
  // En yüksek sayı ikinciden en az 1.5 kat fazlaysa o dil
  const [[best, top], [, second]] = (Object.entries(counts) as [ReportLocale, number][]).sort((a, b) => b[1] - a[1]);
  return { ...counts, language: top >= second * 1.5 ? best : "unknown" };
}

/** Metin ağırlıkla beklenen dilden başka bir dilde mi? (emin değilse false) */
export function isWrongLanguage(texts: string[], expected: ReportLocale): boolean {
  const guess = detectLanguage(texts);
  return guess.language !== "unknown" && guess.language !== expected;
}

function rewriteRequest(locale: ReportLocale): string {
  return (
    `Your previous answer was not written in ${NAME[locale]}. Rewrite the SAME answer with the same structure, ` +
    `ids, source ids, numbers and values, but write every text field only in ${NAME[locale]}. ` +
    "Do not add or remove information. Do not translate proper names, company or product names, program names, URLs or patent numbers."
  );
}

export type GenerateInLanguageOptions<T> = {
  model: LanguageModel;
  /** Modelden beklenen şema; tip derleyiciyi yormasın diye gevşek, sonuç T olarak döner */
  schema: z.ZodType;
  instructions: string;
  prompt: string;
  locale: ReportLocale;
  /** Dil kontrolüne girecek metin alanları (adlar, URL'ler hariç) */
  texts: (output: T) => string[];
  maxOutputTokens?: number;
  abortSignal?: AbortSignal;
};

/**
 * Yapılandırılmış çıktı üretir; çıktı ağırlıkla başka dildeyse aynı modelden
 * bir kez yeniden yazmasını ister. Yeniden yazma da başka dildeyse ya da hata
 * verirse ilk çıktı döner (rewritten: "failed").
 */
export async function generateObjectInLanguage<T>(
  options: GenerateInLanguageOptions<T>,
): Promise<{ output: T; rewritten: "no" | "yes" | "failed" }> {
  const common = {
    model: options.model,
    output: Output.object({ schema: options.schema }),
    instructions: options.instructions,
    maxOutputTokens: options.maxOutputTokens,
    maxRetries: 0, // yeniden deneme çağıranda (worker); sağlayıcı yedeği getModel'de
    abortSignal: options.abortSignal,
    // Akıl yürütme token'ları dakikalık sınırı ve maliyeti etkiliyor: düşük tut
    providerOptions: {
      groq: { reasoningEffort: "low" },
      google: { thinkingConfig: { thinkingLevel: "low" } },
    },
  };
  const first = await generateText({ ...common, prompt: options.prompt });
  const output = first.output as T;
  if (!isWrongLanguage(options.texts(output), options.locale)) return { output, rewritten: "no" };

  try {
    const second = await generateText({
      ...common,
      messages: [
        { role: "user", content: options.prompt },
        { role: "assistant", content: JSON.stringify(output) },
        { role: "user", content: rewriteRequest(options.locale) },
      ],
    });
    const rewritten = second.output as T;
    if (isWrongLanguage(options.texts(rewritten), options.locale)) return { output, rewritten: "failed" };
    return { output: rewritten, rewritten: "yes" };
  } catch (error) {
    if (options.abortSignal?.aborted) throw error;
    return { output, rewritten: "failed" };
  }
}
