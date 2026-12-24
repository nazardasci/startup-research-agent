import { Suspense } from "react";
import { connection } from "next/server";
import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { Alert, AlertDescription } from "@/components/ui/alert";
import AuthLayout from "@/components/auth/AuthLayout";
import SignupForm from "@/components/auth/SignupForm";
import Loading from "@/components/Loading";
import { Link } from "@/i18n/navigation";
import { isOpenSignup } from "@/lib/orgs/policy";

// Kayıt: herkese açık kayıt sadece SRA_OPEN_SIGNUP=1 iken. Kapalıyken (varsayılan) form yok;
// kayıt yöneticinin verdiği davet linkiyle (/invite/<token>). env istek anında okunur.
export default function SignupPage() {
  const t = useTranslations("Auth.signup");
  return (
    <AuthLayout title={t("title")} description={t("description")}>
      <Suspense fallback={<Loading />}>
        <Signup />
      </Suspense>
    </AuthLayout>
  );
}

async function Signup() {
  await connection();
  if (isOpenSignup(process.env)) return <SignupForm />;
  const t = await getTranslations("Auth.signup");
  return (
    <div className="flex flex-col gap-6">
      <Alert role="status" className="border-border bg-card">
        <AlertDescription>{t("closed")}</AlertDescription>
      </Alert>
      <p className="text-sm text-muted-foreground">
        {t("haveAccount")}{" "}
        <Link href="/login" className="font-medium text-brand underline decoration-brand/40 underline-offset-4 hover:text-brand-hover">
          {t("loginLink")}
        </Link>
      </p>
    </div>
  );
}
