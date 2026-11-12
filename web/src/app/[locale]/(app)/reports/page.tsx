import { Suspense } from "react";
import { useTranslations } from "next-intl";
import PageHeader from "@/components/app/PageHeader";
import RecentReports from "@/components/app/RecentReports";
import Loading from "@/components/Loading";

// Raporlar: kullanıcının tüm raporları (şimdilik en son 50)
export default function ReportsPage() {
  const t = useTranslations("ReportsPage");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <Suspense fallback={<Loading />}>
        <RecentReports limit={50} />
      </Suspense>
    </>
  );
}
