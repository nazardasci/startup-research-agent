import { ReportLanguageSchema } from "@sra/shared";
import { describeError } from "@sra/agents";
import { z } from "zod";
import { getReport } from "@/lib/reports/full";
import { signedPdfUrl } from "@/lib/reports/pdf-file";
import { createRequestClient } from "@/lib/supabase/request";

// POST /api/reports/[id]/pdf  { locale }: detaylı raporun bu dildeki PDF'i.
//   - Rapor kullanıcının kendi oturumuyla okunur (RLS: sadece kendi raporu).
//   - Üretim, Storage ve önbellek: lib/reports/pdf-file.ts
//   - Dönen { url }: 60 sn geçerli, indirme olarak açılan imzalı adres.

export const maxDuration = 300;

// Web tr/en gönderir; mobil arayüzü es/ru ise o dili (rapor o dile çevrilir)
const BodySchema = z.object({ locale: ReportLanguageSchema });

export async function POST(request: Request, ctx: RouteContext<"/api/reports/[id]/pdf">) {
  const { id } = await ctx.params;
  const body = BodySchema.safeParse(await request.json().catch(() => null));
  if (!z.uuid().safeParse(id).success || !body.success) {
    return Response.json({ error: "invalidInput" }, { status: 400 });
  }
  const { locale } = body.data;

  // Oturum: çerez (web) ya da "Authorization: Bearer <token>" (mobil)
  const { supabase, userId } = await createRequestClient(request);
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });

  try {
    const lookup = await getReport(id, locale, { client: supabase });
    if (lookup.status !== "full") return Response.json({ error: "notFound" }, { status: 404 });
    const result = await signedPdfUrl(lookup.report, locale, userId);
    if (result.status !== "ok") return Response.json({ error: "notFound" }, { status: 404 });
    return Response.json({ url: result.url });
  } catch (error) {
    console.error("[pdf] failed:", JSON.stringify(describeError(error)));
    return Response.json({ error: "failed" }, { status: 500 });
  }
}
