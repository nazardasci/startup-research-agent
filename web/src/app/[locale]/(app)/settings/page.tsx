import { Suspense } from "react";
import { getLocale } from "next-intl/server";
import { useTranslations } from "next-intl";
import PageHeader from "@/components/app/PageHeader";
import Loading from "@/components/Loading";
import SettingsView from "@/components/settings/SettingsView";
import { fetchAccountOverview, fetchShareLinks } from "@/lib/account/queries";
import { requireUser } from "@/lib/auth/user";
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
  const [overview, shares] = await Promise.all([fetchAccountOverview(supabase, user.id), fetchShareLinks(supabase, locale)]);
  return <SettingsView overview={overview} shares={shares} email={user.email} />;
}
