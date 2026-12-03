"use client";

import { useRef, useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { IdeaDefinition } from "@sra/shared";
import type { AskableField, DefineAnswer, DefineQuestion } from "@sra/agents";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { useRouter } from "@/i18n/navigation";
import { flattenAnswers, setRoundAnswers, type AnswersByRound } from "@/lib/ideas/answers";
import { defineIdea, type DefineActionResult } from "@/lib/ideas/define-action";
import DefineQuestions from "./DefineQuestions";
import DefinitionCard from "./DefinitionCard";
import QuotaSummary from "./QuotaSummary";

// Ana paneldeki fikir akışı:
//   metin -> (sunucuda runDefineStep) -> sorular | tanım kartı | ret gerekçesi
//   tanım onaylanınca POST /api/ideas -> /ideas/[id]
// Not: @sra/agents'tan sadece tip alınır; model kodu tarayıcıya gelmez.

type Phase =
  | { kind: "compose" }
  | { kind: "questions"; round: number; questions: DefineQuestion[] }
  | { kind: "definition"; definition: IdeaDefinition; missing: AskableField[] }
  | { kind: "rejected"; reason: string };

export type FlowError =
  | "unauthorized"
  | "invalidInput"
  | "defineFailed"
  | "invalidDefinition"
  | "dailyLimit"
  | "globalLimit"
  | "createFailed";

type ErrorState = { code: FlowError; used?: number; limit?: number };
const QUOTA_ERRORS: readonly FlowError[] = ["dailyLimit", "globalLimit"];

export default function IdeaFlow() {
  const t = useTranslations("IdeaFlow");
  const router = useRouter();
  // Server Action locale'i kendisi okuyamaz; sayfanın dilini parametre olarak gönderiyoruz
  const locale = useLocale();
  const [text, setText] = useState("");
  const [phase, setPhase] = useState<Phase>({ kind: "compose" });
  // Cevaplar tur bazında: aynı tur tekrar gönderilirse eklenmez, değiştirilir
  const [answersByRound, setAnswersByRound] = useState<AnswersByRound>({});
  const [error, setError] = useState<ErrorState | null>(null);
  // Kota hatasından sonra kalan hak satırı yeniden okunur
  const [quotaKey, setQuotaKey] = useState(0);
  const [pending, startTransition] = useTransition();
  // Butonlar istek sürerken devre dışı; ref ayrıca, React yeniden çizmeden
  // gelen çift tıklamayı/Enter'ı da engeller
  const inFlight = useRef(false);

  function run(task: () => Promise<void>) {
    if (inFlight.current) return;
    inFlight.current = true;
    setError(null);
    startTransition(async () => {
      try {
        await task();
      } finally {
        inFlight.current = false;
      }
    });
  }

  function handleResult(result: DefineActionResult) {
    if (result.status === "error") return showError({ code: result.error, used: result.used, limit: result.limit });
    if (result.status === "questions") {
      setPhase({ kind: "questions", round: result.round, questions: result.questions });
    } else if (result.status === "definition") {
      setPhase({ kind: "definition", definition: result.definition, missing: result.missing });
    } else {
      setPhase({ kind: "rejected", reason: result.reason });
    }
  }

  function showError(next: ErrorState) {
    setError(next);
    if (QUOTA_ERRORS.includes(next.code)) setQuotaKey((key) => key + 1);
  }

  function define(round: number, answers: DefineAnswer[]) {
    run(async () => {
      handleResult(await defineIdea({ locale, text, round, answers }));
    });
  }

  function startOver() {
    setPhase({ kind: "compose" });
    setAnswersByRound({});
    setError(null);
  }

  function submitCompose(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setAnswersByRound({});
    define(0, []);
  }

  function submitAnswers(round: number, roundAnswers: DefineAnswer[]) {
    if (inFlight.current) return;
    const next = setRoundAnswers(answersByRound, round, roundAnswers);
    setAnswersByRound(next);
    define(round, flattenAnswers(next));
  }

  function confirm(definition: IdeaDefinition) {
    run(async () => {
      try {
        const response = await fetch("/api/ideas", {
          method: "POST",
          headers: { "content-type": "application/json" },
          // Rapor dili: profildeki varsayılan rapor dili (Ayarlar > Tercihler)
          body: JSON.stringify({ definition }),
        });
        const body = (await response.json().catch(() => ({}))) as { id?: string; error?: FlowError; used?: number; limit?: number };
        if (response.ok && body.id) {
          router.push(`/ideas/${body.id}`);
          return;
        }
        showError({ code: body.error ?? "createFailed", used: body.used, limit: body.limit });
      } catch {
        setError({ code: "createFailed" });
      }
    });
  }

  const errorAlert = error && (
    <Alert variant="destructive">
      <AlertDescription>{t(`errors.${error.code}`, { used: error.used ?? error.limit ?? 0, limit: error.limit ?? 0 })}</AlertDescription>
    </Alert>
  );

  if (phase.kind === "questions") {
    return (
      <div className="flex flex-col gap-4">
        <DefineQuestions
          key={phase.round}
          round={phase.round}
          questions={phase.questions}
          pending={pending}
          onSubmit={(newAnswers) => submitAnswers(phase.round, newAnswers)}
          onStartOver={startOver}
        />
        {errorAlert}
      </div>
    );
  }

  if (phase.kind === "definition") {
    return (
      <div className="flex flex-col gap-4">
        <DefinitionCard
          definition={phase.definition}
          missing={phase.missing}
          pending={pending}
          onConfirm={confirm}
          onInvalid={() => setError({ code: "invalidDefinition" })}
          onStartOver={startOver}
        />
        {errorAlert}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      {phase.kind === "rejected" && (
        <Alert variant="destructive">
          <AlertTitle>{t("rejected.title")}</AlertTitle>
          <AlertDescription>{phase.reason}</AlertDescription>
        </Alert>
      )}

      {/* Metin kutusunun kendi halkası yerine, odaklanınca tüm çerçeve belirginleşir */}
      <form
        onSubmit={submitCompose}
        className="rounded-xl border border-border bg-card transition-colors focus-within:border-ring focus-within:ring-2 focus-within:ring-ring/30"
      >
        <label htmlFor="idea" className="sr-only">
          {t("composer.label")}
        </label>
        <Textarea
          id="idea"
          name="idea"
          rows={5}
          required
          minLength={3}
          maxLength={4000}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            if (phase.kind === "rejected") setPhase({ kind: "compose" });
          }}
          placeholder={t("composer.placeholder")}
          aria-describedby="idea-hint"
          disabled={pending}
          className="min-h-36 resize-y rounded-b-none border-0 bg-transparent px-5 py-4 text-base leading-7 focus-visible:ring-0 md:text-base"
        />
        <div className="flex flex-col gap-3 border-t border-border px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex flex-col gap-1">
            <p id="idea-hint" className="text-sm text-muted-foreground">
              {t("composer.hint")}
            </p>
            <QuotaSummary refreshKey={quotaKey} />
          </div>
          <Button type="submit" size="lg" className="h-10 px-5" disabled={pending} aria-disabled={pending}>
            {pending && <Spinner />}
            {pending ? t("composer.pending") : t("composer.submit")}
          </Button>
        </div>
      </form>
      {errorAlert}
    </div>
  );
}
