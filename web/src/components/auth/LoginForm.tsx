"use client";

import { useActionState } from "react";
import { CircleAlertIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { FieldGroup } from "@/components/ui/field";
import { Link } from "@/i18n/navigation";
import { signIn, type AuthFormState } from "@/lib/auth/actions";
import AuthField from "./AuthField";
import SubmitButton from "./SubmitButton";

const initialState: AuthFormState = {};

export default function LoginForm() {
  const t = useTranslations("Auth");
  const locale = useLocale();
  const [state, formAction, pending] = useActionState(signIn, initialState);
  const fieldError = (key?: string) => (key ? t(`errors.${key}`) : undefined);

  return (
    <form action={formAction} noValidate>
      <input type="hidden" name="locale" value={locale} />

      {/* Gönderilirken alanlar kilitlenir */}
      <fieldset disabled={pending} className="flex flex-col gap-6">
        {state.error && (
          <Alert variant="destructive">
            <CircleAlertIcon />
            <AlertDescription>{t(`errors.${state.error}`)}</AlertDescription>
          </Alert>
        )}

        <FieldGroup className="gap-5">
          <AuthField
            name="email"
            type="email"
            label={t("fields.email")}
            placeholder={t("fields.emailPlaceholder")}
            autoComplete="email"
            required
            defaultValue={state.values?.email}
            error={fieldError(state.fieldErrors?.email)}
          />
          <AuthField
            name="password"
            type="password"
            label={t("fields.password")}
            autoComplete="current-password"
            required
            error={fieldError(state.fieldErrors?.password)}
          />
        </FieldGroup>

        <SubmitButton pending={pending} label={t("login.submit")} pendingLabel={t("login.pending")} />
      </fieldset>

      <p className="mt-6 text-sm text-muted-foreground">
        {t("login.noAccount")}{" "}
        <Link href="/signup" className="font-medium text-brand underline decoration-brand/40 underline-offset-4 hover:text-brand-hover">
          {t("login.signupLink")}
        </Link>
      </p>
    </form>
  );
}
