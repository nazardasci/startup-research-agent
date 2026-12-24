import { Suspense } from "react";
import { useTranslations } from "next-intl";
import PageHeader from "@/components/app/PageHeader";
import OrgIdeaFlow from "@/components/ideas/OrgIdeaFlow";
import Loading from "@/components/Loading";

// Yeni fikir: ana paneldeki akışın aynısı (metin -> sorular -> tanım -> tarama)
export default function NewIdeaPage() {
  const t = useTranslations("NewIdeaPage");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <Suspense fallback={<Loading />}>
        <OrgIdeaFlow />
      </Suspense>
    </>
  );
}
