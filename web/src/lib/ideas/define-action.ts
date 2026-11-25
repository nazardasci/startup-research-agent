"use server";

import { describeError, runDefineStep } from "@sra/agents";
import { getCurrentUser } from "@/lib/auth/user";
import { DefineInputSchema as InputSchema, type DefineActionResult, type DefineInputPayload } from "./define-input";

// Tanım adımı (Server Action): ana paneldeki metin + varsa soru cevapları
// sunucuda runDefineStep'e (Groq) gönderilir. Model anahtarları sadece
// sunucuda kalır. Locale istemciden parametre olarak gelir (Server Action
// içinde getLocale / root params kullanılamaz; bkz. lib/i18n/action-locale.ts).

export type { DefineActionResult, DefineInputPayload };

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
