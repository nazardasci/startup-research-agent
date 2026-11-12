import { useTranslations } from "next-intl";
import ComingSoon from "@/components/app/ComingSoon";
import PageHeader from "@/components/app/PageHeader";

// Raporlarım: fikir listesi sonraki aşamada
export default function IdeasPage() {
  const t = useTranslations("IdeasPage");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <ComingSoon />
    </>
  );
}
