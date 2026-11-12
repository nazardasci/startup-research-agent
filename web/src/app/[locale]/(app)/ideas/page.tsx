import { useTranslations } from "next-intl";

// Şimdilik boş: fikir listesi sonraki aşamada
export default function IdeasPage() {
  const t = useTranslations("IdeasPage");
  return <h1 className="text-2xl font-bold tracking-tight text-ink">{t("title")}</h1>;
}
