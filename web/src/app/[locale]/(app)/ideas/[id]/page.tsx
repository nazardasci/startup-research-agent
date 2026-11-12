import { useTranslations } from "next-intl";
import ComingSoon from "@/components/app/ComingSoon";
import PageHeader from "@/components/app/PageHeader";

// Fikir detayı (versiyonlar, tarama ilerlemesi, karar): sonraki aşamada.
// Not: id henüz okunmuyor; okunduğunda <Suspense> içinde okunmalı (cacheComponents).
export default function IdeaDetailPage() {
  const t = useTranslations("IdeaDetailPage");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <ComingSoon />
    </>
  );
}
