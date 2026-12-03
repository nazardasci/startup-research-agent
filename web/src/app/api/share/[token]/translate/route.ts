import { ReportLanguageSchema } from "@sra/shared";
import { describeError } from "@sra/agents";
import { z } from "zod";
import { ensureTranslation } from "@/lib/reports/translation";
import { allowShareRequest } from "@/lib/share/rate-limit";
import { resolveShare } from "@/lib/share/report";

// POST /api/share/[token]/translate  { locale }: paylaşılan rapor ziyaretçinin
// dilinde değilse çevirir ve önbelleğe yazar (sahibin sayfasıyla aynı önbellek).
// Geçersiz linkte 404. IP başına dakikada 30 istek.

export const maxDuration = 300;

// Web tr/en gönderir; mobil arayüzü es/ru ise o dili (rapor o dile çevrilir)
const BodySchema = z.object({ locale: ReportLanguageSchema });

export async function POST(request: Request, ctx: RouteContext<"/api/share/[token]/translate">) {
  if (!allowShareRequest(request.headers)) return Response.json({ error: "rateLimited" }, { status: 429 });
  const { token } = await ctx.params;
  const body = BodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "invalidInput" }, { status: 400 });

  try {
    const target = await resolveShare(token, false);
    if (!target) return Response.json({ error: "notFound" }, { status: 404 });
    const outcome = await ensureTranslation(target.reportId, body.data.locale, { asAdmin: true });
    if (outcome.status === "notFound" || outcome.kind !== "full") return Response.json({ error: "notFound" }, { status: 404 });
    return Response.json({ ok: true, translated: outcome.translated });
  } catch (error) {
    console.error("[share-translate] failed:", JSON.stringify(describeError(error)));
    return Response.json({ error: "failed" }, { status: 500 });
  }
}
