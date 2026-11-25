import { z } from "zod";
import { ASKABLE_FIELDS, MAX_ROUNDS, type DefineResult } from "@sra/agents";
import { routing } from "@/i18n/routing";

// Tanım adımının girdisi: web'in Server Action'ı (define-action.ts) ve mobil
// uygulamanın kullandığı POST /api/ideas/define aynı doğrulamayı kullanır.

export const DefineInputSchema = z.object({
  // İstemciden gelir (useLocale); sadece routing.locales'teki diller geçerli
  locale: z.string().pipe(z.enum(routing.locales)),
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

export type DefineError = "unauthorized" | "invalidInput" | "defineFailed" | "dailyLimit";

/** Hata kodları IdeaFlow.errors.* çeviri anahtarlarıdır (dailyLimit: limit sayısıyla). */
export type DefineActionResult = DefineResult | { status: "error"; error: DefineError; limit?: number };
