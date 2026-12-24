"use client";

import { useActionState } from "react";
import { CircleAlertIcon, MailCheckIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { buttonVariants } from "@/components/ui/button";
import { FieldGroup } from "@/components/ui/field";
import { Link } from "@/i18n/navigation";
import { signUp, type AuthFormState } from "@/lib/auth/actions";
import { cn } from "@/lib/utils";
import AuthField from "./AuthField";
import SubmitButton from "./SubmitButton";

const initialState: AuthFormState = {};

/** invite: davet linkiyle kayıt (token gizli alanda; e-posta davettekiyle sabit) */
export default function SignupForm({ invite }: { invite?: { token: string; email: string } }) {
  const t = useTranslations("Auth");
  const locale = useLocale();
  const [state, formAction, pending] = useActionState(signUp, initialState);
  const fieldError = (key?: string) => (key ? t(`errors.${key}`) : undefined);

  // Kayıt tamam, onay e-postası bekleniyor
  if (state.checkEmail) {
    return (
      <div className="flex flex-col gap-6">
        <Alert role="status" className="border-border bg-card">
          <MailCheckIcon className="text-foreground" />
          <AlertTitle className="font-medium">{t("signup.checkEmailTitle")}</AlertTitle>
          <AlertDescription>
            {t("signup.checkEmail", { email: state.values?.email ?? "" })}
          </AlertDescription>
        </Alert>
        <Link
          href="/login"
          className={cn(buttonVariants({ variant: "outline", size: "lg" }), "h-10 w-full")}
        >
          {t("signup.loginLink")}
        </Link>
      </div>
    );
  }

  return (
    <form action={formAction} noValidate>
      <input type="hidden" name="locale" value={locale} />
      {invite && <input type="hidden" name="invite" value={invite.token} />}

      <fieldset disabled={pending} className="flex flex-col gap-6">
        {state.error && (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertDescription>{t(`errors.${state.error}`)}</AlertDescription>
          </Alert>
        )}

        <FieldGroup className="gap-5">
          <AuthField
            name="name"
            type="text"
            label={t("fields.name")}
            placeholder={t("fields.namePlaceholder")}
            autoComplete="name"
            required
            maxLength={100}
            defaultValue={state.values?.name}
            error={fieldError(state.fieldErrors?.name)}
          />
          <AuthField
            name="email"
            type="email"
            label={t("fields.email")}
            placeholder={t("fields.emailPlaceholder")}
            autoComplete="email"
            required
            readOnly={Boolean(invite)}
            defaultValue={invite?.email ?? state.values?.email}
            error={fieldError(state.fieldErrors?.email)}
          />
          <AuthField
            name="password"
            type="password"
            label={t("fields.password")}
            autoComplete="new-password"
            required
            minLength={8}
            maxLength={72}
            hint={t("fields.passwordHint")}
            error={fieldError(state.fieldErrors?.password)}
          />
        </FieldGroup>

        <SubmitButton
          pending={pending}
          label={t("signup.submit")}
          pendingLabel={t("signup.pending")}
        />
      </fieldset>

      <p className="mt-6 text-sm text-muted-foreground">
        {t("signup.haveAccount")}{" "}
        <Link href="/login" className="font-medium text-brand underline decoration-brand/40 underline-offset-4 hover:text-brand-hover">
          {t("signup.loginLink")}
        </Link>
      </p>
    </form>
  );
}
