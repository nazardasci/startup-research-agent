"use client";

import { useSyncExternalStore } from "react";
import { useTranslations } from "next-intl";
import { readDraft } from "@/lib/draft";

// Taslak sadece bu sekmede tutulur ve sayfa açıkken değişmez; bu yüzden
// abonelik gerekmez. Sunucuda taslak yoktur ("").
const subscribe = () => () => {};
const getServerSnapshot = () => "";

// Ana panelde yazılan taslağı gösterir (varsa).
export default function DraftPreview() {
  const t = useTranslations("NewIdeaPage");
  const draft = useSyncExternalStore(subscribe, readDraft, getServerSnapshot);

  if (!draft) return null;

  return (
    <figure className="rounded-xl border border-border bg-card px-5 py-4">
      <figcaption className="text-sm text-muted-foreground">{t("draftLabel")}</figcaption>
      <blockquote className="mt-2 leading-7 whitespace-pre-wrap text-foreground">{draft}</blockquote>
    </figure>
  );
}
