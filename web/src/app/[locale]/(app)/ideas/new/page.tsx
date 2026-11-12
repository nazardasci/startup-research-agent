import { useTranslations } from "next-intl";
import ComingSoon from "@/components/app/ComingSoon";
import PageHeader from "@/components/app/PageHeader";

// Yeni fikir: IdeaDefinition formu sonraki aşamada
export default function NewIdeaPage() {
  const t = useTranslations("NewIdeaPage");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <ComingSoon />
    </>
  );
}
