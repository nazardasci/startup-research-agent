import { useTranslations } from "next-intl";
import AuthLayout from "@/components/auth/AuthLayout";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

// E-posta onay bağlantısı geçersiz veya süresi dolmuşsa buraya gelinir
export default function AuthErrorPage() {
  const t = useTranslations("Auth.confirmError");
  return (
    <AuthLayout title={t("title")} description={t("description")}>
      <Link href="/login" className={cn(buttonVariants({ size: "lg" }), "h-10 w-full font-medium")}>
        {t("backToLogin")}
      </Link>
    </AuthLayout>
  );
}
