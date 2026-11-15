import { useTranslations } from "next-intl";
import PageHeader from "@/components/app/PageHeader";
import IdeaFlow from "@/components/ideas/IdeaFlow";

// Yeni fikir: ana paneldeki akışın aynısı (metin -> sorular -> tanım -> tarama)
export default function NewIdeaPage() {
  const t = useTranslations("NewIdeaPage");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <IdeaFlow />
    </>
  );
}
