import { useTranslations } from "next-intl";
import AuthCard from "@/components/auth/AuthCard";
import SignupForm from "@/components/auth/SignupForm";

export default function SignupPage() {
  const t = useTranslations("Auth.signup");
  return (
    <AuthCard title={t("title")} description={t("description")}>
      <SignupForm />
    </AuthCard>
  );
}
