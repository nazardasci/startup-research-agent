import { ReportLanguageSchema } from "@sra/shared";
import { describeError } from "@sra/agents";
import { z } from "zod";
import { signedPdfUrl } from "@/lib/reports/pdf-file";
import { allowShareRequest } from "@/lib/share/rate-limit";
import { getSharedReport } from "@/lib/share/report";

// POST /api/share/[token]/pdf  { locale }: paylaşılan raporun PDF'i (giriş yok).
// Link geçerliyse sahibinin PDF'iyle aynı dosya kullanılır (gerekirse üretilir).
// Geçersiz linkte 404 (sebep söylenmez). IP başına dakikada 30 istek.

export const maxDuration = 300;

// Web tr/en gönderir; mobil arayüzü es/ru ise o dili (rapor o dile çevrilir)
const BodySchema = z.object({ locale: ReportLanguageSchema });

export async function POST(request: Request, ctx: RouteContext<"/api/share/[token]/pdf">) {
  if (!allowShareRequest(request.headers)) return Response.json({ error: "rateLimited" }, { status: 429 });
  const { token } = await ctx.params;
  const body = BodySchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "invalidInput" }, { status: 400 });
  const { locale } = body.data;

  try {
    const shared = await getSharedReport(token, locale, false);
    if (!shared) return Response.json({ error: "notFound" }, { status: 404 });
    const result = await signedPdfUrl(shared.report, locale, shared.target.ownerId, { asAdmin: true });
    if (result.status !== "ok") return Response.json({ error: "notFound" }, { status: 404 });
    return Response.json({ url: result.url });
  } catch (error) {
    console.error("[share-pdf] failed:", JSON.stringify(describeError(error)));
    return Response.json({ error: "failed" }, { status: 500 });
  }
}
