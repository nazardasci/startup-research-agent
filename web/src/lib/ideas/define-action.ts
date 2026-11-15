"use server";

import { z } from "zod";
import { ASKABLE_FIELDS, MAX_ROUNDS, describeError, runDefineStep, type DefineResult } from "@sra/agents";
import { getCurrentUser } from "@/lib/auth/user";
import { routing } from "@/i18n/routing";

// Tanım adımı (Server Action): ana paneldeki metin + varsa soru cevapları
// sunucuda runDefineStep'e (Groq) gönderilir. Model anahtarları sadece
// sunucuda kalır. Locale istemciden parametre olarak gelir (Server Action
// içinde getLocale / root params kullanılamaz; bkz. lib/i18n/action-locale.ts).

const InputSchema = z.object({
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

export type DefineInputPayload = z.input<typeof InputSchema>;

/** Hata kodları IdeaFlow.errors.* çeviri anahtarlarıdır. */
export type DefineActionResult = DefineResult | { status: "error"; error: "unauthorized" | "invalidInput" | "defineFailed" };

export async function defineIdea(payload: DefineInputPayload): Promise<DefineActionResult> {
  const user = await getCurrentUser();
  if (!user) return { status: "error", error: "unauthorized" };

  const parsed = InputSchema.safeParse(payload);
  if (!parsed.success) return { status: "error", error: "invalidInput" };

  try {
    return await runDefineStep(parsed.data);
  } catch (error) {
    // Ayrıntı sunucu loguna: hata türü, HTTP kodu, model adı, kısaltılmış yanıt
    // gövdesi. Anahtarlar ve kullanıcının metni yazılmaz (bkz. agents/src/errors.ts).
    console.error("defineIdea failed:", JSON.stringify(describeError(error)));
    return { status: "error", error: "defineFailed" };
  }
}
