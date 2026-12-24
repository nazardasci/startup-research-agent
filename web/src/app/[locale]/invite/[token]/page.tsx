import { Suspense } from "react";
import { headers } from "next/headers";
import { connection } from "next/server";
import { getTranslations } from "next-intl/server";
import { useTranslations } from "next-intl";
import { Alert, AlertDescription } from "@/components/ui/alert";
import AuthLayout from "@/components/auth/AuthLayout";
import JoinOrgForm from "@/components/auth/JoinOrgForm";
import SignOutButton from "@/components/auth/SignOutButton";
import SignupForm from "@/components/auth/SignupForm";
import Loading from "@/components/Loading";
import { Link } from "@/i18n/navigation";
import { getCurrentUser } from "@/lib/auth/user";
import { checkInvitation, normalizeEmail } from "@/lib/orgs/invite-token";
import { findInvitation, type InvitationWithOrg } from "@/lib/orgs/invitations";
import { clientKey, inviteLimiter } from "@/lib/orgs/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";

// Kurum daveti: /invite/<token>. Token sadece özetiyle aranır (service role; sayfa herkese açık,
// IP başına hız sınırı). Geçersiz / süresi geçmiş / kullanılmış / iptal edilmiş davet ayırt
// edilmeden "geçersiz" denir. Giriş yapmamışsa davetteki e-postayla kayıt formu; giriş yapmışsa
// ve e-postası davettekiyse "Kuruma katıl".
export default function InvitePage({ params }: PageProps<"/[locale]/invite/[token]">) {
  const t = useTranslations("Invite");
  return (
    <AuthLayout title={t("title")}>
      <Suspense fallback={<Loading />}>
        <Invite params={params} />
      </Suspense>
    </AuthLayout>
  );
}

async function Invite({ params }: { params: Promise<{ token: string }> }) {
  // İstek anında: hız sınırı ve davet geçerliliği saate bağlı
  await connection();
  const { token } = await params;
  const t = await getTranslations("Invite");
  const message = (text: string) => (
    <Alert role="status" className="border-border bg-card">
      <AlertDescription>{text}</AlertDescription>
    </Alert>
  );
  if (!inviteLimiter(clientKey(await headers()))) return message(t("rateLimited"));

  let invitation: InvitationWithOrg | null = null;
  try {
    invitation = await findInvitation(createAdminClient(), token);
  } catch (error) {
    console.error("[invite] davet okunamadı:", error instanceof Error ? error.message : String(error));
    return message(t("failed"));
  }
  const check = checkInvitation(invitation, new Date());
  if (!check.ok || !invitation) return message(t("invalid"));

  const user = await getCurrentUser();
  if (user) {
    if (normalizeEmail(user.email ?? "") !== invitation.email) {
      return (
        <div className="flex flex-col gap-4">
          {message(t("otherAccount", { email: invitation.email }))}
          <SignOutButton />
        </div>
      );
    }
    return (
      <div className="flex flex-col gap-4">
        <p className="text-muted-foreground">{t("joinIntro", { org: invitation.org_name })}</p>
        <JoinOrgForm token={token} />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <p className="text-muted-foreground">{t("signupIntro", { org: invitation.org_name, email: invitation.email })}</p>
      <SignupForm invite={{ token, email: invitation.email }} />
      <p className="text-sm text-muted-foreground">
        {t("existingAccount")}{" "}
        <Link href="/login" className="font-medium text-brand underline decoration-brand/40 underline-offset-4 hover:text-brand-hover">
          {t("loginLink")}
        </Link>
      </p>
    </div>
  );
}
