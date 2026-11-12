import { useTranslations } from "next-intl";

export default function Loading() {
  const t = useTranslations("Common");
  return (
    <p role="status" className="text-sm text-zinc-500 dark:text-zinc-400">
      {t("loading")}
    </p>
  );
}
