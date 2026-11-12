import { useTranslations } from "next-intl";
import ComingSoon from "@/components/app/ComingSoon";
import PageHeader from "@/components/app/PageHeader";

// Rapor sayfası (kaynaklı rapor + PDF): sonraki aşamada.
// Not: id henüz okunmuyor; okunduğunda <Suspense> içinde okunmalı (cacheComponents).
export default function ReportPage() {
  const t = useTranslations("ReportPage");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <ComingSoon />
    </>
  );
}
