"use server";

import { getLocale } from "next-intl/server";
import { z } from "zod";
import { ASKABLE_FIELDS, MAX_ROUNDS, runDefineStep, type DefineResult } from "@sra/agents";
import { getCurrentUser } from "@/lib/auth/user";

// Tanım adımı (Server Action): ana paneldeki metin + varsa soru cevapları
// sunucuda runDefineStep'e (Groq) gönderilir. Model anahtarları sadece
// sunucuda kalır.

const InputSchema = z.object({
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

export type DefineInputPayload = z.input<typeof InputSchema>;

/** Hata kodları IdeaFlow.errors.* çeviri anahtarlarıdır. */
export type DefineActionResult = DefineResult | { status: "error"; error: "unauthorized" | "invalidInput" | "defineFailed" };

export async function defineIdea(payload: DefineInputPayload): Promise<DefineActionResult> {
  const user = await getCurrentUser();
  if (!user) return { status: "error", error: "unauthorized" };

  const parsed = InputSchema.safeParse(payload);
  if (!parsed.success) return { status: "error", error: "invalidInput" };

  const locale = (await getLocale()) === "en" ? "en" : "tr";
  try {
    return await runDefineStep({ ...parsed.data, locale });
  } catch (error) {
    // Ayrıntı sunucu loguna (anahtar içermez: sadece hata türü)
    console.error("defineIdea failed:", error instanceof Error ? error.name : "unknown");
    return { status: "error", error: "defineFailed" };
  }
}
