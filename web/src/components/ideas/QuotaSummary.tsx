"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";
import type { QuotaView } from "@/lib/ideas/quota";
import { cn } from "@/lib/utils";

// Fikir girişinde "Bugün kalan: 2 tarama, 1 derin araştırma". Limitler sunucu
// env'inde olduğu için GET /api/quota'dan okunur (çerez oturumu). Okunamazsa
// hiçbir şey gösterilmez; asıl kontrol zaten sunucuda (insertJob).
// refreshKey değişince yeniden okunur (ör. kota hatasından sonra).

export default function QuotaSummary({ refreshKey = 0, className }: { refreshKey?: number; className?: string }) {
  const t = useTranslations("Quota");
  const [quota, setQuota] = useState<QuotaView | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/quota", { signal: controller.signal, cache: "no-store" })
      .then((response) => (response.ok ? (response.json() as Promise<QuotaView>) : null))
      .then((data) => setQuota(data))
      .catch(() => {});
    return () => controller.abort();
  }, [refreshKey]);

  if (!quota) return null;
  const empty = !quota.unlimited && (quota.systemBusy || quota.scan.remaining === 0);
  return (
    <p className={cn("text-sm", empty ? "text-score-weak" : "text-muted-foreground", className)} aria-live="polite">
      {quota.unlimited
        ? t("unlimited")
        : quota.systemBusy
          ? t("systemBusy")
          : t("remaining", { scan: quota.scan.remaining, deep: quota.deep.remaining })}
    </p>
  );
}
