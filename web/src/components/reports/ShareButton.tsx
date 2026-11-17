"use client";

import { useCallback, useId, useRef, useState } from "react";
import { useFormatter, useLocale, useTranslations } from "next-intl";
import { Share2Icon, XIcon } from "lucide-react";
import CopyButton from "@/components/reports/CopyButton";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { createShareLink, listShareLinks, revokeShareLink, type ShareLink } from "@/lib/share/actions";
import { cn } from "@/lib/utils";

// "Paylaş": salt okunur, süreli link oluşturur (1 / 7 / 30 gün), kopyalatır ve
// aktif linkleri (oluşturulma, bitiş, görüntülenme) iptal ettirir.
// Link sadece oluşturulduğu anda gösterilir (veritabanında token'ın özeti var).
// Pencere: yerel <dialog> (Esc ile kapanır, odak içeride kalır).

const DURATIONS = [1, 7, 30] as const;

export default function ShareButton({ reportId }: { reportId: string }) {
  const t = useTranslations("ReportPage");
  const format = useFormatter();
  const locale = useLocale();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [days, setDays] = useState<(typeof DURATIONS)[number]>(7);
  const [links, setLinks] = useState<ShareLink[] | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState<"create" | string | null>(null);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    const result = await listShareLinks(reportId);
    if (result.status === "ok") setLinks(result.links);
    else setError(true);
  }, [reportId]);

  function open() {
    setError(false);
    setUrl(null);
    dialog.current?.showModal();
    void load();
  }

  async function create() {
    setBusy("create");
    setError(false);
    const result = await createShareLink({ reportId, days });
    if (result.status === "ok") {
      setUrl(`${window.location.origin}/${locale}/share/${result.token}`);
      setLinks(result.links);
    } else setError(true);
    setBusy(null);
  }

  async function revoke(shareId: string) {
    setBusy(shareId);
    setError(false);
    const result = await revokeShareLink({ reportId, shareId });
    if (result.status === "ok") setLinks(result.links);
    else setError(true);
    setBusy(null);
  }

  const date = (iso: string) => format.dateTime(new Date(iso), { dateStyle: "medium", timeStyle: "short" });

  return (
    <>
      <Button type="button" variant="outline" size="lg" className="bg-card" onClick={open} aria-haspopup="dialog">
        <Share2Icon aria-hidden="true" />
        {t("share.button")}
      </Button>
      <dialog
        ref={dialog}
        aria-labelledby={titleId}
        className="m-auto w-[min(32rem,calc(100vw-2rem))] rounded-xl bg-card p-0 text-foreground ring-1 ring-foreground/10 backdrop:bg-background/70"
      >
        <div className="flex flex-col gap-5 p-5">
          <div className="flex items-start justify-between gap-4">
            <div className="flex flex-col gap-1">
              <h2 id={titleId} className="font-heading text-lg font-semibold">
                {t("share.title")}
              </h2>
              <p className="text-sm text-muted-foreground">{t("share.description")}</p>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              aria-label={t("share.close")}
              onClick={() => dialog.current?.close()}
            >
              <XIcon aria-hidden="true" />
            </Button>
          </div>

          <fieldset className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-medium">{t("share.duration")}</legend>
            <div className="flex flex-wrap gap-2">
              {DURATIONS.map((d) => (
                <label
                  key={d}
                  className={cn(
                    "cursor-pointer rounded-lg px-3 py-1.5 text-sm ring-1 ring-border has-checked:bg-brand/15 has-checked:text-foreground has-checked:ring-brand has-focus-visible:outline-2 has-focus-visible:outline-ring",
                    "text-muted-foreground",
                  )}
                >
                  <input
                    type="radio"
                    name={`${titleId}-days`}
                    value={d}
                    checked={days === d}
                    onChange={() => setDays(d)}
                    className="sr-only"
                  />
                  {t("share.days", { count: d })}
                </label>
              ))}
            </div>
          </fieldset>

          <Button type="button" onClick={() => void create()} disabled={busy !== null} className="self-start">
            {busy === "create" ? <Spinner /> : null}
            {busy === "create" ? t("share.creating") : t("share.create")}
          </Button>

          {url && (
            <div className="flex flex-col gap-2 rounded-lg bg-surface-2 p-3">
              <p role="status" className="text-sm">
                {t("share.created")}
              </p>
              <div className="flex items-center gap-2">
                <label className="sr-only" htmlFor={`${titleId}-url`}>
                  {t("share.linkLabel")}
                </label>
                <input
                  id={`${titleId}-url`}
                  readOnly
                  value={url}
                  onFocus={(e) => e.currentTarget.select()}
                  className="h-8 min-w-0 flex-1 rounded-lg border border-input bg-input/30 px-2.5 font-mono text-xs"
                />
                <CopyButton text={url} />
              </div>
            </div>
          )}

          <div className="flex flex-col gap-2">
            <h3 className="text-sm font-medium">{t("share.active")}</h3>
            {links === null ? (
              <p className="flex items-center gap-2 text-sm text-muted-foreground">
                <Spinner /> {t("share.loading")}
              </p>
            ) : links.length === 0 ? (
              <p className="text-sm text-muted-foreground">{t("share.none")}</p>
            ) : (
              <ul className="divide-y divide-border border-y border-border">
                {links.map((link) => (
                  <li key={link.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <span className="flex min-w-0 flex-col">
                      <span>{t("share.expiresAt", { date: date(link.expiresAt) })}</span>
                      <span className="text-xs text-muted-foreground">
                        {t("share.createdAt", { date: date(link.createdAt) })} ·{" "}
                        {t("share.views", { count: link.viewCount })}
                      </span>
                    </span>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      disabled={busy !== null}
                      onClick={() => void revoke(link.id)}
                    >
                      {busy === link.id ? <Spinner /> : null}
                      {busy === link.id ? t("share.revoking") : t("share.revoke")}
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <p role="alert" className="text-sm text-destructive empty:hidden">
            {error ? t("share.error") : null}
          </p>
        </div>
      </dialog>
    </>
  );
}
