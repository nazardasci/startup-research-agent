"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import { useLocale, useTranslations } from "next-intl";
import { LanguagesIcon, TriangleAlertIcon } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

// Rapor arayüz dilinde değilse ilk açılışta çeviriyi başlatır
// (POST /api/reports/[id]/translate) ve bu sırada kısa bir durum gösterir.
// Paylaşım sayfasında endpoint /api/share/<token>/translate olur.
// Çeviri bitince sayfa yenilenir (onDone verilmişse o çağrılır). Çeviri
// başarısız olursa rapor orijinal dilinde (children) gösterilir.

type State = "translating" | "failed";

export default function ReportTranslator({
  reportId,
  endpoint,
  onDone,
  children,
}: {
  reportId: string;
  endpoint?: string;
  onDone?: () => void | Promise<void>;
  /** Orijinal dildeki rapor (sadece çeviri başarısız olursa gösterilir) */
  children: ReactNode;
}) {
  const t = useTranslations("ReportTranslation");
  const locale = useLocale();
  const router = useRouter();
  const [state, setState] = useState<State>("translating");
  const started = useRef(false);

  const run = useCallback(async () => {
    setState("translating");
    try {
      const response = await fetch(endpoint ?? `/api/reports/${reportId}/translate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ locale }),
      });
      if (!response.ok) throw new Error("translate");
      if (onDone) await onDone();
      else router.refresh();
    } catch {
      setState("failed");
    }
  }, [reportId, endpoint, locale, onDone, router]);

  useEffect(() => {
    // Geliştirmede efekt iki kez çalışır; çeviri bir kez başlatılır
    if (started.current) return;
    started.current = true;
    void run();
  }, [run]);

  if (state === "translating") {
    return (
      <div role="status" className="flex items-start gap-3 rounded-lg border border-border bg-muted/40 p-4">
        <Spinner className="mt-0.5 size-5 shrink-0" />
        <div className="flex flex-col gap-1">
          <p className="font-medium">{t("translating")}</p>
          <p className="text-sm text-muted-foreground">{t("translatingBody")}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <Alert>
        <TriangleAlertIcon aria-hidden="true" />
        <AlertDescription className="flex flex-wrap items-center gap-3">
          <span>{t("failed")}</span>
          <Button size="sm" variant="outline" onClick={() => void run()}>
            <LanguagesIcon aria-hidden="true" />
            {t("retry")}
          </Button>
        </AlertDescription>
      </Alert>
      {children}
    </div>
  );
}
