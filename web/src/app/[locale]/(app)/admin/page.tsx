import { Suspense } from "react";
import { notFound } from "next/navigation";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import AdminView from "@/components/admin/AdminView";
import PageHeader from "@/components/app/PageHeader";
import Loading from "@/components/Loading";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { requireUser } from "@/lib/auth/user";
import { loadAdminOrgs } from "@/lib/orgs/admin";
import { isAdminUser } from "@/lib/orgs/policy";

// Yönetim: kurumlar, kotalar, üyeler, davetler, bu ayın kullanımı. Sadece SRA_ADMIN_USER_IDS;
// diğerlerine 404. Veri service role ile, yönetici kontrolünden sonra okunur.
export default function AdminPage() {
  const t = useTranslations("Admin");
  return (
    <>
      <PageHeader title={t("title")} description={t("description")} />
      <Suspense fallback={<Loading />}>
        <Admin />
      </Suspense>
    </>
  );
}

async function Admin() {
  const user = await requireUser();
  if (!isAdminUser(user.id, process.env)) notFound();
  const data = await loadAdminOrgs();
  if (data.missing) {
    const t = await getTranslations("Admin");
    return (
      <Alert role="status">
        <AlertDescription>{t("missingSchema")}</AlertDescription>
      </Alert>
    );
  }
  return <AdminView orgs={data.orgs} />;
}
