"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { CircleXIcon, FlagIcon, RotateCcwIcon } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useRouter } from "@/i18n/navigation";
import type { DecisionChoice } from "@/lib/ideas/decision";
import type { PivotReason } from "@/lib/ideas/versions";

// Ön rapordan sonra üç karar: Ele, İyileştir, Kabul et.
// Kayıtlar sunucuda (/api/ideas/[id]/decision); başarılı olunca sayfa yeniden
// okunur (router.refresh): iyileştirmede yeni versiyonun taraması, kabulde
// "Detaylı rapor hazırlanıyor" görünür. "Ele" satır içi onay ister; "İyileştir"
// pivotları rapordaki zayıf noktalarla birlikte bir pencerede (<dialog>) gösterir.

/** Fikrin karar durumu (sayfa sunucuda okur) */
export type DecisionState = {
  ideaId: string;
  ideaStatus: string;
  /** Bu raporun kararı verildiyse */
  decided: boolean;
  roundsLeft: number;
  /** Kabul edildi ve detaylı rapor yazıldı */
  fullReportReady?: boolean;
};

type Mode = "idle" | "confirmReject" | "improve";

const ERROR_CODES = [
  "unauthorized",
  "invalidInput",
  "notFound",
  "alreadyDecided",
  "noRoundsLeft",
  "dailyLimit",
  "dailyDeepLimit",
  "globalLimit",
  "orgMonthlyLimit",
  "orgMonthlyDeepLimit",
  "orgBudget",
  "improveFailed",
  "noChange",
  "scanRunning",
  "failed",
] as const;
type ErrorCode = (typeof ERROR_CODES)[number];

const CUSTOM = "custom";

export default function DecisionPanel({
  ideaId,
  reportId,
  reasons,
  roundsLeft,
}: {
  ideaId: string;
  reportId: string;
  reasons: PivotReason[];
  roundsLeft: number;
}) {
  const t = useTranslations("IdeaDetailPage.decision");
  const report = useTranslations("IdeaDetailPage.report");
  const locale = useLocale();
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("idle");
  const [pending, setPending] = useState<DecisionChoice | null>(null);
  const [error, setError] = useState<{ code: ErrorCode; used?: number; limit?: number } | null>(null);
  const [selected, setSelected] = useState<string>(reasons.length ? "0" : CUSTOM);
  const [custom, setCustom] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const ids = useId();

  const change = selected === CUSTOM ? custom.trim() : (reasons[Number(selected)]?.pivot ?? "");
  const busy = pending !== null;

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (mode === "improve" && !element.open) element.showModal();
    if (mode !== "improve" && element.open) element.close();
  }, [mode]);

  async function submit(choice: DecisionChoice) {
    setPending(choice);
    setError(null);
    try {
      const response = await fetch(`/api/ideas/${ideaId}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ choice, reportId, locale, ...(choice === "improve" ? { change } : {}) }),
      });
      if (response.ok) {
        setMode("idle");
        router.refresh();
        return; // sayfa yenilenince bu panel kaybolur
      }
      const body = (await response.json().catch(() => null)) as { error?: string; used?: number; limit?: number } | null;
      const code = ERROR_CODES.find((c) => c === body?.error) ?? "failed";
      setError({ code, used: body?.used, limit: body?.limit });
    } catch {
      setError({ code: "failed" });
    }
    setPending(null);
  }

  const errorAlert = error && (
    <Alert variant="destructive">
      <CircleXIcon />
      <AlertDescription>{t(`errors.${error.code}`, { used: error.used ?? error.limit ?? 0, limit: error.limit ?? 0 })}</AlertDescription>
    </Alert>
  );
  const option =
    "flex cursor-pointer items-start gap-3 rounded-lg bg-surface-2 p-3 text-sm text-foreground has-checked:ring-1 has-checked:ring-brand";

  return (
    <div className="flex flex-col gap-4 border-t border-border pt-4">
      <h3 className="font-medium text-foreground">{t("title")}</h3>

      {mode !== "improve" && errorAlert}

      {mode !== "confirmReject" && (
        <div className="grid gap-2 sm:grid-cols-3">
          <Button variant="destructive" size="lg" className="h-11" disabled={busy} onClick={() => setMode("confirmReject")}>
            {t("reject")}
          </Button>
          <Button
            variant="outline"
            size="lg"
            className="h-11"
            disabled={busy || roundsLeft === 0}
            aria-describedby={`${ids}-rounds`}
            onClick={() => {
              setError(null);
              setMode("improve");
            }}
          >
            {t("improve")}
          </Button>
          <Button size="lg" className="h-11" disabled={busy} onClick={() => void submit("accept")}>
            {pending === "accept" && <Spinner />}
            {t("accept")}
          </Button>
          <p id={`${ids}-rounds`} className="text-sm text-muted-foreground sm:col-span-3">
            {roundsLeft > 0 ? t("roundsLeft", { count: roundsLeft }) : t("noRoundsLeft")}
          </p>
        </div>
      )}

      {mode === "confirmReject" && (
        <div className="flex flex-col gap-3" role="group" aria-labelledby={`${ids}-reject`}>
          <p id={`${ids}-reject`} className="text-sm text-foreground">
            {t("rejectConfirm")}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button variant="destructive" size="lg" disabled={busy} onClick={() => void submit("reject")}>
              {pending === "reject" && <Spinner />}
              {t("rejectYes")}
            </Button>
            <Button variant="ghost" size="lg" disabled={busy} onClick={() => setMode("idle")}>
              {t("cancel")}
            </Button>
          </div>
        </div>
      )}

      <dialog
        ref={dialog}
        aria-labelledby={`${ids}-improve`}
        onCancel={(event) => {
          // Model çalışırken Esc pencereyi kapatmasın
          if (busy) event.preventDefault();
        }}
        onClose={() => setMode((current) => (current === "improve" ? "idle" : current))}
        className="m-auto w-[calc(100%-2rem)] max-w-2xl rounded-xl bg-card p-0 text-foreground ring-1 ring-foreground/10 backdrop:bg-black/60"
      >
        <form
          className="flex max-h-[85dvh] flex-col gap-4 overflow-y-auto p-4 sm:p-6"
          onSubmit={(event) => {
            event.preventDefault();
            if (change.length >= 3) void submit("improve");
          }}
        >
          <h3 id={`${ids}-improve`} className="font-heading text-lg font-semibold text-foreground">
            {t("improveTitle")}
          </h3>
          {mode === "improve" && errorAlert}
          <fieldset className="flex min-w-0 flex-col gap-2" disabled={busy}>
            <legend className="mb-2 text-sm text-muted-foreground">{t("improveLegend")}</legend>
            {reasons.map((reason, i) => (
              <label key={i} className={option}>
                <input
                  type="radio"
                  name={`${ids}-pivot`}
                  value={String(i)}
                  checked={selected === String(i)}
                  onChange={() => setSelected(String(i))}
                  className="mt-0.5 accent-(--brand)"
                />
                <span className="flex min-w-0 flex-col gap-1">
                  <span className="font-medium">{reason.pivot}</span>
                  <span className="text-xs text-muted-foreground">
                    {t(reason.linked ? "pivotLinked" : "pivotWeakest", {
                      criterion: report(`criterion.${reason.criterion}`),
                      value: reason.value,
                    })}
                    {reason.flag && (
                      <span className="ml-2 inline-flex items-center gap-1">
                        <FlagIcon className="size-3" aria-hidden="true" />
                        {report(`flag.${reason.flag}`)}
                      </span>
                    )}
                  </span>
                  <span className="line-clamp-2 text-xs text-muted-foreground">{reason.rationale}</span>
                </span>
              </label>
            ))}
            <label className={option}>
              <input
                type="radio"
                name={`${ids}-pivot`}
                value={CUSTOM}
                checked={selected === CUSTOM}
                onChange={() => setSelected(CUSTOM)}
                className="mt-0.5 accent-(--brand)"
              />
              {t("customOption")}
            </label>
            {selected === CUSTOM && (
              <Textarea
                aria-label={t("customLabel")}
                placeholder={t("customPlaceholder")}
                value={custom}
                maxLength={1000}
                onChange={(event) => setCustom(event.target.value)}
                autoFocus
              />
            )}
          </fieldset>
          <p className="text-sm text-muted-foreground">{t("improveNote", { count: roundsLeft })}</p>
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="lg" disabled={busy || change.length < 3}>
              {pending === "improve" && <Spinner />}
              {pending === "improve" ? t("improving") : t("improveSubmit")}
            </Button>
            <Button type="button" variant="ghost" size="lg" disabled={busy} onClick={() => setMode("idle")}>
              {t("cancel")}
            </Button>
          </div>
        </form>
      </dialog>
    </div>
  );
}

/** Tarama rapor üretemediyse: aynı sürüm için yeni tarama (tur harcamaz) */
export function RetryScan({ ideaId }: { ideaId: string }) {
  const t = useTranslations("IdeaDetailPage.decision");
  const locale = useLocale();
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<{ code: ErrorCode; used?: number; limit?: number } | null>(null);

  async function retry() {
    setPending(true);
    setError(null);
    try {
      const response = await fetch(`/api/ideas/${ideaId}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ choice: "retry", locale }),
      });
      if (response.ok) {
        router.refresh();
        return;
      }
      const body = (await response.json().catch(() => null)) as { error?: string; used?: number; limit?: number } | null;
      setError({ code: ERROR_CODES.find((c) => c === body?.error) ?? "failed", used: body?.used, limit: body?.limit });
    } catch {
      setError({ code: "failed" });
    }
    setPending(false);
  }

  return (
    <div className="flex flex-col items-start gap-3 rounded-xl bg-card p-4 ring-1 ring-foreground/10">
      <div className="flex flex-col gap-1">
        <h3 className="font-medium text-foreground">{t("retryTitle")}</h3>
        <p className="text-sm text-muted-foreground">{t("retryBody")}</p>
      </div>
      {error && (
        <Alert variant="destructive">
          <CircleXIcon />
          <AlertDescription>{t(`errors.${error.code}`, { used: error.used ?? error.limit ?? 0, limit: error.limit ?? 0 })}</AlertDescription>
        </Alert>
      )}
      <Button variant="outline" size="lg" disabled={pending} onClick={() => void retry()}>
        {pending ? <Spinner /> : <RotateCcwIcon aria-hidden="true" />}
        {t("retry")}
      </Button>
    </div>
  );
}

/** Ön rapor kartının karar alanı: butonlar ya da verilmiş karar */
export function DecisionArea({
  reportId,
  reasons,
  decision,
}: {
  reportId: string;
  reasons: PivotReason[];
  decision: DecisionState;
}) {
  const t = useTranslations("IdeaDetailPage.decision");
  if (decision.ideaStatus === "accepted" && decision.fullReportReady) {
    return (
      <p className="border-t border-border pt-4 text-sm text-muted-foreground">
        <span className="font-medium text-foreground">{t("acceptedReadyTitle")}</span> {t("acceptedReadyBody")}
      </p>
    );
  }
  if (decision.ideaStatus === "accepted") {
    return (
      <Alert>
        <Spinner className="text-brand" />
        <AlertDescription>
          <span className="font-medium text-foreground">{t("acceptedTitle")}</span> {t("acceptedBody")}
        </AlertDescription>
      </Alert>
    );
  }
  if (decision.ideaStatus === "archived" || decision.ideaStatus === "rejected") {
    return <p className="border-t border-border pt-4 text-sm text-muted-foreground">{t("rejectedNote")}</p>;
  }
  if (decision.decided) {
    return <p className="border-t border-border pt-4 text-sm text-muted-foreground">{t("decidedNote")}</p>;
  }
  return (
    <DecisionPanel
      ideaId={decision.ideaId}
      reportId={reportId}
      reasons={reasons}
      roundsLeft={decision.roundsLeft}
    />
  );
}
