import { useEffect, useRef, useState } from "react";
import { translateReport } from "./api";
import { useI18n } from "./i18n";

// Rapor arayüz dilinde değilse web'in çeviri API'si çağrılır (POST
// /api/reports/[id]/translate, Bearer). Çeviri sunucuda kaydedilir; bitince
// onDone raporu yeniden okur. Her rapor + dil + deneme için bir kez istenir.

export function useReportTranslation(reportId: string | null, needed: boolean, onDone: () => Promise<void>) {
  const { locale } = useI18n();
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  }, [onDone]);

  const key = reportId ? `${reportId}:${locale}:${attempt}` : null;
  useEffect(() => {
    if (!reportId || !needed) return;
    let active = true;
    const mine = `${reportId}:${locale}:${attempt}`;
    translateReport(reportId, locale).then(async (result) => {
      if (!active) return;
      if (result.ok) await done.current();
      else setFailedKey(mine);
    });
    return () => {
      active = false;
    };
  }, [reportId, needed, locale, attempt]);

  const failed = needed && key !== null && failedKey === key;
  return { translating: needed && !failed, failed, retry: () => setAttempt((a) => a + 1) };
}
