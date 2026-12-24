"use server";

import { describeError, getTaskModel, runDefineStep } from "@sra/agents";
import { modelEnvForUser } from "@/lib/server/llm";
import { getCurrentUser } from "@/lib/auth/user";
import { createClient } from "@/lib/supabase/server";
import { DefineInputSchema as InputSchema, type DefineActionResult, type DefineInputPayload } from "./define-input";
import { quotaFailure } from "./define-quota";
import { checkDailyQuota } from "./jobs";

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

  // Günlük limit doluysa model çağrılmaz (onay adımında da ayrıca kontrol edilir)
  const blocked = quotaFailure(await checkDailyQuota(await createClient(), user.id, "scan", parsed.data.locale));
  if (blocked) return blocked;

  try {
    return await runDefineStep(parsed.data, { model: getTaskModel("define", await modelEnvForUser(user.id, "define")) });
  } catch (error) {
    // Ayrıntı sunucu loguna: hata türü, HTTP kodu, model adı, kısaltılmış yanıt
    // gövdesi. Anahtarlar ve kullanıcının metni yazılmaz (bkz. agents/src/errors.ts).
    console.error("defineIdea failed:", JSON.stringify(describeError(error)));
    return { status: "error", error: "defineFailed" };
  }
}
