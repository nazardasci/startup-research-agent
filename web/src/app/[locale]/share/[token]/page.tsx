import { Suspense } from "react";
import type { Metadata } from "next";
import { getFormatter, getLocale, getTranslations } from "next-intl/server";
import { EyeIcon } from "lucide-react";
import PageHeader from "@/components/app/PageHeader";
import Loading from "@/components/Loading";
import FullReportView from "@/components/reports/FullReportView";
import PdfDownloadButton from "@/components/reports/PdfDownloadButton";
import ReportTranslator from "@/components/reports/ReportTranslator";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import type { ReportLocale } from "@/lib/reports/localize";
import { getSharedReport } from "@/lib/share/report";

// Herkese açık, salt okunur paylaşılan rapor: /<dil>/share/<token>.
// Link (token) sunucuda doğrulanır; geçerliyse görüntülenme sayılır ve rapor
// service role ile okunur. Sahibin e-postası, adı ya da hesap bilgisi
// gösterilmez; karar, paylaş butonları ve menü yok. Geçersiz, süresi dolmuş
// ya da iptal edilmiş link için aynı nötr sayfa (sebep söylenmez).
// Arama motorları dizine eklemez; dış bağlantılara Referer (token) gitmez.
// Hız sınırı: proxy (IP başına dakikada 30 istek).

export const metadata: Metadata = {
  robots: { index: false, follow: false },
  referrer: "no-referrer",
};

export default function SharePage({ params }: PageProps<"/[locale]/share/[token]">) {
  return (
    <Suspense fallback={<Loading />}>
      <SharedReport params={params} />
    </Suspense>
  );
}

async function SharedReport({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const locale = (await getLocale()) as ReportLocale;
  const shared = await getSharedReport(token, locale, true);
  if (!shared) return <InvalidShare />;

  const t = await getTranslations("SharePage");
  const format = await getFormatter();
  const { report } = shared;
  const actions = <PdfDownloadButton reportId={report.id} endpoint={`/api/share/${token}/pdf`} />;
  return (
    <>
      <PageHeader
        title={t("title")}
        description={t("meta", {
          idea: report.ideaTitle,
          date: format.dateTime(new Date(report.createdAt), { dateStyle: "long" }),
        })}
      />
      <p className="-mt-4 mb-8 flex items-center gap-2 text-sm text-muted-foreground">
        <EyeIcon className="size-4" aria-hidden="true" />
        {t("readOnly")}
      </p>
      {report.needsTranslation ? (
        <ReportTranslator reportId={report.id} endpoint={`/api/share/${token}/translate`}>
          <FullReportView report={report} actions={actions} />
        </ReportTranslator>
      ) : (
        <FullReportView report={report} actions={actions} />
      )}
    </>
  );
}

async function InvalidShare() {
  const t = await getTranslations("SharePage");
  return (
    <div className="mx-auto flex max-w-3xl flex-col items-start gap-4 border-y border-border py-8">
      <div>
        <h1 className="text-xl font-semibold text-foreground">{t("invalidTitle")}</h1>
        <p className="mt-1 text-muted-foreground">{t("invalidBody")}</p>
      </div>
      <Link href="/" className={buttonVariants({ variant: "outline" })}>
        {t("home")}
      </Link>
    </div>
  );
}
