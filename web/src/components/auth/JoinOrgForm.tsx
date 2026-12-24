"use client";

import { useActionState } from "react";
import { CircleAlertIcon } from "lucide-react";
import { useLocale, useTranslations } from "next-intl";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { joinOrganization, type JoinState } from "@/lib/orgs/actions";
import SubmitButton from "./SubmitButton";

const initialState: JoinState = {};

/** Giriş yapmış hesabın kurum davetini kabul etmesi */
export default function JoinOrgForm({ token }: { token: string }) {
  const t = useTranslations("Invite");
  const te = useTranslations("Auth.errors");
  const locale = useLocale();
  const [state, formAction, pending] = useActionState(joinOrganization, initialState);
  return (
    <form action={formAction} className="flex flex-col gap-4">
      <input type="hidden" name="locale" value={locale} />
      <input type="hidden" name="invite" value={token} />
      {state.error && (
        <Alert variant="destructive">
          <CircleAlertIcon />
          <AlertDescription>{te(state.error)}</AlertDescription>
        </Alert>
      )}
      <SubmitButton pending={pending} label={t("join")} pendingLabel={t("joining")} />
    </form>
  );
}
