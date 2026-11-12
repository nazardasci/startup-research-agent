"use client";

import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { useRouter } from "@/i18n/navigation";
import { saveDraft } from "@/lib/draft";

// Ana paneldeki büyük metin kutusu. Şimdilik "Araştır" taslağı saklayıp
// /ideas/new'e gider; asıl tarama formu sonraki aşamada bağlanacak.
export default function IdeaComposer() {
  const t = useTranslations("Dashboard.composer");
  const router = useRouter();

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = new FormData(event.currentTarget).get("idea");
    saveDraft(typeof text === "string" ? text.trim() : "");
    router.push("/ideas/new");
  }

  return (
    // Metin kutusunun kendi halkası yerine, odaklanınca tüm çerçeve belirginleşir
    <form
      onSubmit={handleSubmit}
      className="rounded-xl border border-border bg-card transition-colors focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/30"
    >
      <label htmlFor="idea" className="sr-only">
        {t("label")}
      </label>
      <Textarea
        id="idea"
        name="idea"
        rows={5}
        placeholder={t("placeholder")}
        aria-describedby="idea-hint"
        className="min-h-36 resize-y rounded-b-none border-0 bg-transparent px-5 py-4 text-base leading-7 focus-visible:ring-0 md:text-base"
      />
      <div className="flex flex-col gap-3 border-t border-border px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
        <p id="idea-hint" className="text-sm text-muted-foreground">
          {t("hint")}
        </p>
        <Button type="submit" size="lg" className="h-10 px-5">
          {t("submit")}
        </Button>
      </div>
    </form>
  );
}
