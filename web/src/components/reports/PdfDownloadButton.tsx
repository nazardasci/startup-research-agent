"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { DownloadIcon } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";

// "PDF indir": sunucu PDF'i üretip Storage'a yükler (daha önce üretildiyse
// tekrar üretmez) ve kısa süreli imzalı bir indirme adresi döner. PDF arayüz
// dilindedir; her dil ayrı dosyadır. Paylaşım sayfasında endpoint
// /api/share/<token>/pdf olur.

export default function PdfDownloadButton({ reportId, endpoint }: { reportId: string; endpoint?: string }) {
  const t = useTranslations("ReportPage.pdf");
  const locale = useLocale();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState(false);

  async function download() {
    setPending(true);
    setError(false);
    try {
      const response = await fetch(endpoint ?? `/api/reports/${reportId}/pdf`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ locale }),
      });
      const body = (await response.json().catch(() => null)) as { url?: string } | null;
      if (!response.ok || !body?.url) throw new Error("pdf");
      window.location.assign(body.url);
    } catch {
      setError(true);
    }
    setPending(false);
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <Button size="lg" disabled={pending} onClick={() => void download()}>
        {pending ? <Spinner /> : <DownloadIcon aria-hidden="true" />}
        {pending ? t("preparing") : t("download")}
      </Button>
      <p role="status" className="text-sm text-destructive">
        {error ? t("error") : null}
      </p>
    </div>
  );
}
