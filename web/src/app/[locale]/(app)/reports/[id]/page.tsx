import { Suspense } from "react";
import { notFound } from "next/navigation";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { z } from "zod";
import PageHeader from "@/components/app/PageHeader";
import Loading from "@/components/Loading";
import FullReportView from "@/components/reports/FullReportView";
import ReportTranslator from "@/components/reports/ReportTranslator";
import { redirect } from "@/i18n/navigation";
import { getReport } from "@/lib/reports/full";
import type { ReportLocale } from "@/lib/reports/localize";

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
          <FullReportView report={report} />
        </ReportTranslator>
      ) : (
        <FullReportView report={report} />
      )}
    </>
  );
}
