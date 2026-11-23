"use client";

import { useId, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { CircleXIcon } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useRouter } from "@/i18n/navigation";
import type { DecisionChoice } from "@/lib/ideas/decision";

// Ön rapordan sonra üç karar: Ele, İyileştir, Kabul et.
// Kayıtlar sunucuda (/api/ideas/[id]/decision); başarılı olunca sayfa yeniden
// okunur (router.refresh): iyileştirmede yeni versiyonun taraması, kabulde
// "Detaylı rapor hazırlanıyor" görünür. Tarayıcı diyaloğu yok; "Ele" satır içi onay ister.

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
  "improveFailed",
  "failed",
] as const;
type ErrorCode = (typeof ERROR_CODES)[number];

const CUSTOM = "custom";

export default function DecisionPanel({
  ideaId,
  reportId,
  pivots,
  roundsLeft,
}: {
  ideaId: string;
  reportId: string;
  pivots: string[];
  roundsLeft: number;
}) {
  const t = useTranslations("IdeaDetailPage.decision");
  const locale = useLocale();
  const router = useRouter();
  const [mode, setMode] = useState<Mode>("idle");
  const [pending, setPending] = useState<DecisionChoice | null>(null);
  const [error, setError] = useState<{ code: ErrorCode; limit?: number } | null>(null);
  const [selected, setSelected] = useState<string>(pivots.length ? "0" : CUSTOM);
  const [custom, setCustom] = useState("");
  const ids = useId();

  const change = selected === CUSTOM ? custom.trim() : (pivots[Number(selected)] ?? "");
  const busy = pending !== null;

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
        router.refresh();
        return; // sayfa yenilenince bu panel kaybolur
      }
      const body = (await response.json().catch(() => null)) as { error?: string; limit?: number } | null;
      const code = ERROR_CODES.find((c) => c === body?.error) ?? "failed";
      setError({ code, limit: body?.limit });
    } catch {
      setError({ code: "failed" });
    }
    setPending(null);
  }

  return (
    <div className="flex flex-col gap-4 border-t border-border pt-4">
      <h3 className="font-medium text-foreground">{t("title")}</h3>

      {error && (
        <Alert variant="destructive">
          <CircleXIcon />
          <AlertDescription>{t(`errors.${error.code}`, { limit: error.limit ?? 0 })}</AlertDescription>
        </Alert>
      )}

      {mode === "idle" && (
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
            onClick={() => setMode("improve")}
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

      {mode === "improve" && (
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (change.length >= 3) void submit("improve");
          }}
        >
          <fieldset className="flex flex-col gap-2" disabled={busy}>
            <legend className="mb-2 text-sm text-muted-foreground">{t("improveLegend")}</legend>
            {pivots.map((pivot, i) => (
              <label
                key={pivot}
                className="flex cursor-pointer items-start gap-3 rounded-lg bg-surface-2 p-3 text-sm text-foreground has-checked:ring-1 has-checked:ring-brand"
              >
                <input
                  type="radio"
                  name={`${ids}-pivot`}
                  value={String(i)}
                  checked={selected === String(i)}
                  onChange={() => setSelected(String(i))}
                  className="mt-0.5 accent-(--brand)"
                />
                {pivot}
              </label>
            ))}
            <label className="flex cursor-pointer items-start gap-3 rounded-lg bg-surface-2 p-3 text-sm text-foreground has-checked:ring-1 has-checked:ring-brand">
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
      )}
    </div>
  );
}

/** Ön rapor kartının karar alanı: butonlar ya da verilmiş karar */
export function DecisionArea({
  reportId,
  pivots,
  decision,
}: {
  reportId: string;
  pivots: string[];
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
      pivots={pivots}
      roundsLeft={decision.roundsLeft}
    />
  );
}
