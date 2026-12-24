"use client";

import { useRef, useState, useTransition } from "react";
import { useLocale, useTranslations } from "next-intl";
import type { IdeaDefinition, MarketRegion } from "@sra/shared";
import type { AskableField, DefineAnswer, DefineQuestion } from "@sra/agents";
import { summaryToIdeaText, type DocumentSummary } from "@sra/agents/document-summary";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { useRouter } from "@/i18n/navigation";
import { flattenAnswers, setRoundAnswers, type AnswersByRound } from "@/lib/ideas/answers";
import { defineIdea, type DefineActionResult } from "@/lib/ideas/define-action";
import DefineQuestions from "./DefineQuestions";
import DefinitionCard from "./DefinitionCard";
import DocumentSummaryCard from "./DocumentSummaryCard";
import DocumentUpload, { type DocumentOutcome } from "./DocumentUpload";
import QuotaSummary from "./QuotaSummary";
import MarketRegionSelect, { DEFAULT_FORM_REGION } from "@/components/MarketRegionSelect";

// Ana paneldeki fikir akışı. İki giriş sekmesi:
//   "Yazarak anlat": metin -> (sunucuda runDefineStep) -> sorular | tanım kartı | ret gerekçesi
//   "Belge yükle":   belge -> POST /api/ideas/document (özet, tarama yok) ->
//                    düzenlenebilir özet -> onay -> özetten metin -> aynı tanım adımı
//   tanım onaylanınca POST /api/ideas -> /ideas/[id] (belgeden geldiyse dosya adıyla)
// Not: @sra/agents'tan sadece tip alınır; "@sra/agents/document-summary" model
// kodu içermez. Model kodu tarayıcıya gelmez.

type Phase =
  | { kind: "compose" }
  | { kind: "docSummary"; summary: DocumentSummary; fileName: string; truncated: boolean }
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
  | "orgMonthlyLimit"
  | "orgBudget"
  | "createFailed";

type ErrorState = { code: FlowError; used?: number; limit?: number };
type Tab = "write" | "upload";
const TABS: readonly Tab[] = ["write", "upload"];
const QUOTA_ERRORS: readonly FlowError[] = ["dailyLimit", "globalLimit", "orgMonthlyLimit", "orgBudget"];

/** defaultRegion: kurum üyesinde kurumun pazar bölgesi (organizations.market_region) */
export default function IdeaFlow({ defaultRegion = DEFAULT_FORM_REGION }: { defaultRegion?: MarketRegion }) {
  const t = useTranslations("IdeaFlow");
  const td = useTranslations("IdeaDocument");
  const router = useRouter();
  // Server Action locale'i kendisi okuyamaz; sayfanın dilini parametre olarak gönderiyoruz
  const locale = useLocale();
  const [text, setText] = useState("");
  // Hedef pazar bölgesi (yazarak ve belgeden ortak); fikre yazılır, sonra değişmez
  const [region, setRegion] = useState<MarketRegion>(defaultRegion);
  const [tab, setTab] = useState<Tab>("write");
  // Tanım adımına giden metin: yazılan metin ya da onaylanan belge özetinden üretilen metin
  const [activeText, setActiveText] = useState("");
  // Fikir belgeden geldiyse dosya adı (POST /api/ideas'a kaynak olarak gider; içerik gitmez)
  const [sourceFile, setSourceFile] = useState<string | null>(null);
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

  function define(ideaText: string, round: number, answers: DefineAnswer[]) {
    run(async () => {
      handleResult(await defineIdea({ locale, text: ideaText, round, answers }));
    });
  }

  function startOver() {
    setPhase({ kind: "compose" });
    setAnswersByRound({});
    setSourceFile(null);
    setError(null);
  }

  function submitCompose(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlight.current) return;
    setAnswersByRound({});
    setSourceFile(null);
    setActiveText(text);
    define(text, 0, []);
  }

  function submitAnswers(round: number, roundAnswers: DefineAnswer[]) {
    if (inFlight.current) return;
    const next = setRoundAnswers(answersByRound, round, roundAnswers);
    setAnswersByRound(next);
    define(activeText, round, flattenAnswers(next));
  }

  function handleDocument(outcome: DocumentOutcome) {
    if (outcome.status === "rejected") return setPhase({ kind: "rejected", reason: outcome.reason });
    setPhase({ kind: "docSummary", summary: outcome.summary, fileName: outcome.fileName, truncated: outcome.truncated });
  }

  // Onaylanan özet normal akışa girer: tanım adımı eksikleri sorar, sonra tanım kartı
  function confirmSummary(summary: DocumentSummary, fileName: string) {
    if (inFlight.current) return;
    const ideaText = summaryToIdeaText(summary, locale === "en" ? "en" : "tr");
    setAnswersByRound({});
    setSourceFile(fileName);
    setActiveText(ideaText);
    define(ideaText, 0, []);
  }

  function selectTab(next: Tab) {
    if (pending || next === tab) return;
    setTab(next);
    setError(null);
    if (phase.kind === "rejected") setPhase({ kind: "compose" });
  }

  function tabKeyDown(event: React.KeyboardEvent<HTMLButtonElement>) {
    if (event.key !== "ArrowRight" && event.key !== "ArrowLeft") return;
    event.preventDefault();
    const next = TABS[(TABS.indexOf(tab) + 1) % TABS.length];
    selectTab(next);
    document.getElementById(`idea-tab-${next}`)?.focus();
  }

  function confirm(definition: IdeaDefinition) {
    run(async () => {
      try {
        const response = await fetch("/api/ideas", {
          method: "POST",
          headers: { "content-type": "application/json" },
          // Rapor dili: profildeki varsayılan rapor dili (Ayarlar > Tercihler)
          body: JSON.stringify({
            definition,
            market_region: region,
            ...(sourceFile ? { source: { kind: "document", file_name: sourceFile } } : {}),
          }),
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

  if (phase.kind === "docSummary") {
    return (
      <div className="flex flex-col gap-4">
        <DocumentSummaryCard
          summary={phase.summary}
          fileName={phase.fileName}
          truncated={phase.truncated}
          pending={pending}
          onConfirm={(summary) => confirmSummary(summary, phase.fileName)}
          onStartOver={startOver}
        />
        {errorAlert}
      </div>
    );
  }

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
        <MarketRegionSelect value={region} onChange={setRegion} disabled={pending} />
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

      <MarketRegionSelect value={region} onChange={setRegion} disabled={pending} />

      <div role="tablist" aria-label={td("tabs.label")} className="inline-flex w-fit gap-1 rounded-lg border border-border bg-card p-1">
        {TABS.map((key) => (
          <button
            key={key}
            id={`idea-tab-${key}`}
            type="button"
            role="tab"
            aria-selected={tab === key}
            aria-controls={`idea-panel-${key}`}
            tabIndex={tab === key ? 0 : -1}
            disabled={pending && tab !== key}
            onClick={() => selectTab(key)}
            onKeyDown={tabKeyDown}
            className={cn(
              "rounded-md px-3 py-1.5 text-sm font-medium transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50 disabled:opacity-50",
              tab === key ? "bg-brand/10 text-foreground" : "text-muted-foreground hover:bg-surface-2 hover:text-foreground",
            )}
          >
            {td(`tabs.${key}`)}
          </button>
        ))}
      </div>

      {tab === "upload" ? (
        <div id="idea-panel-upload" role="tabpanel" aria-labelledby="idea-tab-upload" className="flex flex-col gap-4">
          <DocumentUpload locale={locale} pending={pending} run={run} onResult={handleDocument} />
          {errorAlert}
        </div>
      ) : (
        <div id="idea-panel-write" role="tabpanel" aria-labelledby="idea-tab-write" className="flex flex-col gap-4">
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
      )}
    </div>
  );
}
