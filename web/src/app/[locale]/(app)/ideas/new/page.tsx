import { useTranslations } from "next-intl";
import ActionNote from "@/components/app/ActionNote";
import DraftPreview from "@/components/app/DraftPreview";
import PageHeader from "@/components/app/PageHeader";

// Yeni fikir: IdeaDefinition formu sonraki aşamada bu sayfaya gelecek
export default function NewIdeaPage() {
  const t = useTranslations("NewIdeaPage");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <div className="flex flex-col gap-8">
        <DraftPreview />
        <ActionNote
          title={t("next.title")}
          body={t("next.body")}
          action={{ label: t("next.action"), href: "/ideas" }}
        />
      </div>
    </>
  );
}
