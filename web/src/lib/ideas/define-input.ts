import { z } from "zod";
import { ASKABLE_FIELDS, MAX_ROUNDS, type DefineResult } from "@sra/agents";
import { ReportLanguageSchema } from "@sra/shared";

// Tanım adımının girdisi: web'in Server Action'ı (define-action.ts) ve mobil
// uygulamanın kullandığı POST /api/ideas/define aynı doğrulamayı kullanır.

export const DefineInputSchema = z.object({
  // Tanımın dili. Web useLocale (tr/en) gönderir; mobil es/ru da gönderebilir.
  // Web arayüzünün dilleri (routing.locales) bundan bağımsızdır.
  locale: z.string().pipe(ReportLanguageSchema),
  text: z.string().trim().min(3).max(4000),
  round: z.int().min(0).max(MAX_ROUNDS).default(0),
  answers: z
    .array(
      z.object({
        field: z.enum(ASKABLE_FIELDS),
        question: z.string().trim().min(1).max(500),
        answer: z.string().trim().min(1).max(1000),
      }),
    )
    .max(10)
    .default([]),
});

export type DefineInputPayload = z.input<typeof DefineInputSchema>;

export type DefineError = "unauthorized" | "invalidInput" | "defineFailed" | "dailyLimit" | "globalLimit" | "orgMonthlyLimit" | "orgBudget";

/** Hata kodları IdeaFlow.errors.* çeviri anahtarlarıdır (dailyLimit: used/limit sayılarıyla). */
export type DefineActionResult = DefineResult | { status: "error"; error: DefineError; used?: number; limit?: number };
