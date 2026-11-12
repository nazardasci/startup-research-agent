import { useTranslations } from "next-intl";
import AuthLayout from "@/components/auth/AuthLayout";
import SignupForm from "@/components/auth/SignupForm";

export default function SignupPage() {
  const t = useTranslations("Auth.signup");
  return (
    <AuthLayout title={t("title")} description={t("description")}>
      <SignupForm />
    </AuthLayout>
  );
}
