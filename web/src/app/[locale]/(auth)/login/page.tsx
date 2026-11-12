import { useTranslations } from "next-intl";
import AuthLayout from "@/components/auth/AuthLayout";
import LoginForm from "@/components/auth/LoginForm";

export default function LoginPage() {
  const t = useTranslations("Auth.login");
  return (
    <AuthLayout title={t("title")} description={t("description")}>
      <LoginForm />
    </AuthLayout>
  );
}
