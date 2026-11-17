import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { z } from "zod";
import PageHeader from "@/components/app/PageHeader";
import Loading from "@/components/Loading";
import { ArrowLeftIcon } from "lucide-react";
import FullReportView from "@/components/reports/FullReportView";
import PdfDownloadButton from "@/components/reports/PdfDownloadButton";
import ReportTranslator from "@/components/reports/ReportTranslator";
import ShareButton from "@/components/reports/ShareButton";
import { buttonVariants } from "@/components/ui/button";
import { Link, redirect } from "@/i18n/navigation";
import { getReport } from "@/lib/reports/full";
import type { ReportLocale } from "@/lib/reports/localize";
import { cn } from "@/lib/utils";

// Rapor sayfası: detaylı (full) rapor. Ön rapor istenirse fikir sayfasına
// yönlendirilir (ön rapor ve karar orada). id ve veri istek anında okunur;
// bu yüzden <Suspense> içinde (cacheComponents).
// Rapor her zaman arayüz dilinde gösterilir: başka dilde üretildiyse ve
// çevirisi yoksa ReportTranslator ilk açılışta çevirir (sonra önbellekten).

export default function ReportPage({ params }: PageProps<"/[locale]/reports/[id]">) {
  return (
    <Suspense fallback={<Loading />}>
      <Report params={params} />
    </Suspense>
  );
}

async function Report({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();

  const locale = (await getLocale()) as ReportLocale;
  const lookup = await getReport(id, locale);
  if (lookup.status === "notFound") notFound();
  if (lookup.status === "preliminary") {
    redirect({ href: `/ideas/${lookup.ideaId}`, locale });
    return null;
  }

  const t = await getTranslations("ReportPage");
  const format = await getFormatter();
  const { report } = lookup;
  // Sahibin butonları: fikre dön, paylaş, PDF
  const actions = (
    <>
      <Link href={`/ideas/${report.ideaId}`} className={cn(buttonVariants({ variant: "outline", size: "lg" }), "bg-card")}>
        <ArrowLeftIcon aria-hidden="true" />
        {t("back")}
      </Link>
      <ShareButton reportId={report.id} />
      <PdfDownloadButton reportId={report.id} />
    </>
  );
  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("meta", {
          idea: report.ideaTitle,
          date: format.dateTime(new Date(report.createdAt), { dateStyle: "long" }),
        })}
      />
      {report.needsTranslation ? (
        <ReportTranslator reportId={report.id}>
          <FullReportView report={report} actions={actions} />
        </ReportTranslator>
      ) : (
        <FullReportView report={report} actions={actions} />
      )}
    </>
  );
}
