"use client";

import { useLocale, useTranslations } from "next-intl";
import { signOut } from "@/lib/auth/actions";

export default function SignOutButton({ className }: { className?: string }) {
  const t = useTranslations("Auth");
  const locale = useLocale();

  return (
    <form action={signOut}>
      <input type="hidden" name="locale" value={locale} />
      <button type="submit" className={className}>
        {t("signOut")}
      </button>
    </form>
  );
}
