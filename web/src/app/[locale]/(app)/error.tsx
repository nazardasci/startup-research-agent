"use client";

import { useEffect } from "react";
import { useTranslations } from "next-intl";
import { RotateCwIcon, TriangleAlertIcon } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";

// Korumalı sayfalarda beklenmeyen hata (ör. veritabanı okunamadı).
// Ayrıntı kullanıcıya gösterilmez; tarayıcı konsoluna yazılır.
export default function AppError({ error, retry }: { error: unknown; retry: () => void }) {
  const t = useTranslations("AppStatus.error");

  useEffect(() => {
    console.error(error);
  }, [error]);

  return (
    <div role="alert" className="flex flex-col items-start gap-4 border-y border-border py-8">
      <TriangleAlertIcon aria-hidden="true" className="size-6 text-muted-foreground" />
      <div>
        <h1 className="text-xl font-semibold text-foreground">{t("title")}</h1>
        <p className="mt-1 text-muted-foreground">{t("description")}</p>
      </div>
      <div className="flex flex-wrap gap-3">
        <Button onClick={() => retry()}>
          <RotateCwIcon aria-hidden="true" />
          {t("retry")}
        </Button>
        <Link href="/ideas" className={buttonVariants({ variant: "outline" })}>
          {t("home")}
        </Link>
      </div>
    </div>
  );
}
