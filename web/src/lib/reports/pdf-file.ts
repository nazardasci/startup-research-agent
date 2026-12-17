import "server-only";
import type { FullReportRecord } from "@/lib/reports/full";
import type { ReportLocale } from "@/lib/reports/localize";
import { renderReportPdf } from "@/lib/reports/pdf";
import { ensureTranslation } from "@/lib/reports/translation";
import { createAdminClient } from "@/lib/supabase/admin";

// Detaylı raporun bu dildeki PDF'i için kısa süreli imzalı indirme adresi.
//   - Bu dilin PDF'i daha önce üretildiyse (reports.pdf_paths[locale]) tekrar üretilmez.
//   - Yoksa (gerekirse önce çevrilir) üretilir, Storage "reports" bucket'ına
//     <sahip_id>/<rapor_id>.<dil>.pdf olarak yüklenir (service role) ve yol yazılır.
// Çağıran raporu okuma yetkisini ÖNCE doğrular: sahibin oturumu (RLS) ya da
// geçerli paylaşım linki. ownerId sadece dosya yolu içindir, istemciye gitmez.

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

export type PdfUrlResult = { status: "ok"; url: string } | { status: "notFound" };

export async function signedPdfUrl(
  initial: FullReportRecord,
  locale: ReportLocale,
  ownerId: string,
  options: { asAdmin?: boolean } = {},
): Promise<PdfUrlResult> {
  let report = initial;
  const admin = createAdminClient();
  const storage = admin.storage.from(BUCKET);

  let path = report.pdfPath;
  if (!path) {
    if (report.needsTranslation) {
      // Claude izni oturum kullanıcısına göre: paylaşım linkinde (asAdmin) oturum yok -> legacy
      const translated = await ensureTranslation(report.id, locale, { ...options, userId: options.asAdmin ? null : ownerId });
      if (translated.status !== "ok" || translated.kind !== "full") return { status: "notFound" };
      report = {
        ...report,
        content: translated.content,
        ideaTitle: translated.texts[report.ideaTitle] ?? report.ideaTitle,
        needsTranslation: false,
      };
    }
    path = `${ownerId}/${report.id}.${locale}.pdf`;
    const pdf = await renderReportPdf(report);
    // upsert: aynı anda iki istek gelirse ikincisi aynı dosyanın üstüne yazar
    const { error: uploadError } = await storage.upload(path, pdf, { contentType: "application/pdf", upsert: true });
    if (uploadError) throw new Error(`PDF yüklenemedi: ${uploadError.message}`);
    // Diğer dillerin yolları korunur (en güncel değerle birleştirilir)
    const { data: current } = await admin.from("reports").select("pdf_paths").eq("id", report.id).maybeSingle();
    const existing = current?.pdf_paths && typeof current.pdf_paths === "object" ? current.pdf_paths : {};
    const { error: updateError } = await admin
      .from("reports")
      .update({ pdf_paths: { ...existing, [locale]: path } })
      .eq("id", report.id);
    if (updateError) throw new Error(`pdf_paths yazılamadı: ${updateError.message}`);
  }

  const { data: signed, error: signError } = await storage.createSignedUrl(path, SIGNED_URL_SECONDS, {
    download: fileName(report.ideaTitle),
  });
  if (signError || !signed) throw new Error(`İmzalı adres alınamadı: ${signError?.message}`);
  return { status: "ok", url: signed.signedUrl };
}
