import { ReportLanguageSchema } from "@sra/shared";
import { describeError } from "@sra/agents";
import { z } from "zod";
import { ensureTranslation } from "@/lib/reports/translation";
import { createRequestClient } from "@/lib/supabase/request";

// POST /api/reports/[id]/translate  { locale }
// Rapor (ön ya da detaylı) bu dilde değilse metin alanlarını çevirir ve
// reports.translations'a yazar. Zaten bu dildeyse ya da çeviri varsa hemen döner.
// Çeviri model yedek zinciriyle birkaç dakika sürebilir.

export const maxDuration = 300;

// Web tr/en gönderir; mobil arayüzü es/ru ise o dili (rapor o dile çevrilir)
const BodySchema = z.object({ locale: ReportLanguageSchema });

export async function POST(request: Request, ctx: RouteContext<"/api/reports/[id]/translate">) {
  const { id } = await ctx.params;
  const body = BodySchema.safeParse(await request.json().catch(() => null));
  if (!z.uuid().safeParse(id).success || !body.success) {
    return Response.json({ error: "invalidInput" }, { status: 400 });
  }

  // Oturum: çerez (web) ya da "Authorization: Bearer <token>" (mobil)
  const { supabase, userId } = await createRequestClient(request);
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });

  try {
    const outcome = await ensureTranslation(id, body.data.locale, { client: supabase, userId });
    if (outcome.status === "notFound") return Response.json({ error: "notFound" }, { status: 404 });
    return Response.json({ ok: true, translated: outcome.translated });
  } catch (error) {
    console.error("[translate] failed:", JSON.stringify(describeError(error)));
    return Response.json({ error: "failed" }, { status: 500 });
  }
}
