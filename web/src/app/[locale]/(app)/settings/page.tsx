import { Suspense } from "react";
import { getLocale } from "next-intl/server";
import { useTranslations } from "next-intl";
import PageHeader from "@/components/app/PageHeader";
import Loading from "@/components/Loading";
import SettingsView from "@/components/settings/SettingsView";
import { fetchAccountOverview, fetchShareLinks } from "@/lib/account/queries";
import { getQuotaStatus } from "@/lib/ideas/jobs";
import { quotaView, type QuotaView } from "@/lib/ideas/quota";
import { requireUser } from "@/lib/auth/user";
import { membershipOf, orgQuotaView } from "@/lib/orgs/server";
import { createClient } from "@/lib/supabase/server";

// Ayarlar: profil, tercihler, kullanım, güvenlik, paylaşım linkleri, veri.
// Veriler kullanıcının çerez oturumuyla okunur (RLS: sadece kendi satırları).
export default function SettingsPage() {
  const t = useTranslations("SettingsPage");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <Suspense fallback={<Loading />}>
        <Settings />
      </Suspense>
    </>
  );
}

async function Settings() {
  const user = await requireUser();
  const locale = (await getLocale()) === "en" ? "en" : "tr";
  const supabase = await createClient();
  const [overview, shares, quota, org] = await Promise.all([
    fetchAccountOverview(supabase, user.id),
    fetchShareLinks(supabase, locale),
    loadQuota(user.id),
    membershipOf(user.id).then((membership) => orgQuotaView(membership)),
  ]);
  return <SettingsView overview={overview} quota={quota} org={org} shares={shares} email={user.email} />;
}

/** Kalan günlük hak (sunucu env'indeki limitlerle); okunamazsa bölüm sadece toplamları gösterir */
async function loadQuota(userId: string): Promise<QuotaView | null> {
  try {
    const now = new Date();
    return quotaView(await getQuotaStatus(userId, now), now);
  } catch (error) {
    console.error("[settings] quota:", error instanceof Error ? error.message : String(error));
    return null;
  }
}
