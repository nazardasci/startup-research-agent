import { describeError, getTaskModel, runDefineStep } from "@sra/agents";
import { modelEnvForUser } from "@/lib/server/llm";
import { DefineInputSchema, type DefineActionResult } from "@/lib/ideas/define-input";
import { quotaFailure } from "@/lib/ideas/define-quota";
import { checkDailyQuota } from "@/lib/ideas/jobs";
import { createRequestClient } from "@/lib/supabase/request";

// POST /api/ideas/define: tanım adımı (mobil uygulama için; web aynı işi
// Server Action ile yapar: lib/ideas/define-action.ts). Model anahtarları
// sadece sunucuda kalır. Oturum: çerez ya da "Authorization: Bearer <token>".
// Gövde: { locale, text, round?, answers? }
// Yanıt: DefineResult ({ status: "questions" | "definition" | "rejected" })
// ya da { status: "error", error, used?, limit? } (IdeaFlow.errors.* anahtarı; dailyLimit / globalLimit 429).

function fail(error: "unauthorized" | "invalidInput" | "defineFailed", status: number) {
  return Response.json({ status: "error", error } satisfies DefineActionResult, { status });
}

export async function POST(request: Request) {
  const { supabase, userId } = await createRequestClient(request);
  if (!userId) return fail("unauthorized", 401);

  const parsed = DefineInputSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return fail("invalidInput", 400);

  // Günlük limit doluysa model çağrılmaz, soru sorulmaz
  const blocked = quotaFailure(await checkDailyQuota(supabase, userId, "scan", parsed.data.locale));
  if (blocked) return Response.json(blocked satisfies DefineActionResult, { status: blocked.error === "defineFailed" ? 500 : 429 });

  try {
    return Response.json((await runDefineStep(parsed.data, { model: getTaskModel("define", await modelEnvForUser(userId, "define")) })) satisfies DefineActionResult);
  } catch (error) {
    // Anahtarlar ve kullanıcının metni loglanmaz (bkz. agents/src/errors.ts)
    console.error("POST /api/ideas/define failed:", JSON.stringify(describeError(error)));
    return fail("defineFailed", 502);
  }
}
