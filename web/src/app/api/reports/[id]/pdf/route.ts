import { describeError } from "@sra/agents";
import { z } from "zod";
import { getReport } from "@/lib/reports/full";
import { renderReportPdf } from "@/lib/reports/pdf";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";

// POST /api/reports/[id]/pdf: detaylı raporun PDF'i.
//   - Rapor kullanıcının kendi oturumuyla okunur (RLS: sadece kendi raporu).
//   - PDF daha önce üretildiyse (reports.pdf_path) tekrar üretilmez.
//   - Yoksa üretilir, Storage "reports" bucket'ına <user_id>/<report_id>.pdf
//     olarak yüklenir (service role; kullanıcının yazma izni yok) ve yol yazılır.
//   - Dönen { url }: 60 sn geçerli, indirme olarak açılan imzalı adres.

const BUCKET = "reports";
const SIGNED_URL_SECONDS = 60;

function fileName(title: string): string {
  const slug = title
    .normalize("NFKD")
    .replace(/ı/g, "i")
    .replace(/[^\w\s-]/g, "")
    .trim()
    .replace(/\s+/g, "-")
    .toLowerCase()
    .slice(0, 60);
  return `${slug || "rapor"}.pdf`;
}

export async function POST(_request: Request, ctx: RouteContext<"/api/reports/[id]/pdf">) {
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return Response.json({ error: "invalidInput" }, { status: 400 });

  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  const userId = auth?.claims?.sub;
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });

  try {
    const lookup = await getReport(id);
    if (lookup.status !== "full") return Response.json({ error: "notFound" }, { status: 404 });
    const { report } = lookup;
    const admin = createAdminClient();
    const storage = admin.storage.from(BUCKET);

    let path = report.pdfPath;
    if (!path) {
      path = `${userId}/${report.id}.pdf`;
      const pdf = await renderReportPdf(report);
      // upsert: aynı anda iki istek gelirse ikincisi aynı dosyanın üstüne yazar
      const { error: uploadError } = await storage.upload(path, pdf, { contentType: "application/pdf", upsert: true });
      if (uploadError) throw new Error(`PDF yüklenemedi: ${uploadError.message}`);
      const { error: updateError } = await admin.from("reports").update({ pdf_path: path }).eq("id", report.id);
      if (updateError) throw new Error(`pdf_path yazılamadı: ${updateError.message}`);
    }

    const { data: signed, error: signError } = await storage.createSignedUrl(path, SIGNED_URL_SECONDS, {
      download: fileName(report.ideaTitle),
    });
    if (signError || !signed) throw new Error(`İmzalı adres alınamadı: ${signError?.message}`);
    return Response.json({ url: signed.signedUrl });
  } catch (error) {
    console.error("[pdf] failed:", JSON.stringify(describeError(error)));
    return Response.json({ error: "failed" }, { status: 500 });
  }
}
