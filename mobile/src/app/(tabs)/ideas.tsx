import TabScreen from "@/components/TabScreen";
import { EmptyState } from "@/components/ui";
import { useI18n } from "@/lib/i18n";

// Fikirler: şimdilik boş durum (Adım 2b'de fikir listesi ve yeni fikir akışı gelecek)
export default function Ideas() {
  const { t } = useI18n();
  return (
    <TabScreen title={t("Mobile.ideas.title")}>
      <EmptyState icon="bulb-outline" title={t("Mobile.ideas.emptyTitle")} body={t("Mobile.ideas.emptyBody")} />
    </TabScreen>
  );
}
