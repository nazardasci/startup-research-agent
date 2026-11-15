"use client";

import { useState } from "react";
import { useTranslations } from "next-intl";
import type { DefineAnswer, DefineQuestion } from "@sra/agents";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

// Eksik alanlar için sorular. Seçenekli sorularda butonlar (seçim cevabı
// doldurur), her soruda ayrıca kısa metin alanı var. Boş bırakılan soru
// gönderilmez (kullanıcı bilmiyorsa atlayabilir).

const MAX_ROUNDS = 2;

export default function DefineQuestions({
  round,
  questions,
  pending,
  onSubmit,
  onStartOver,
}: {
  round: number;
  questions: DefineQuestion[];
  pending: boolean;
  onSubmit: (answers: DefineAnswer[]) => void;
  onStartOver: () => void;
}) {
  const t = useTranslations("IdeaFlow");
  const [values, setValues] = useState<string[]>(() => questions.map(() => ""));

  function setValue(index: number, value: string) {
    setValues((prev) => prev.map((v, i) => (i === index ? value : v)));
  }

  function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onSubmit(
      questions.flatMap((q, i) => {
        const answer = values[i].trim();
        return answer ? [{ field: q.field, question: q.text, answer }] : [];
      }),
    );
  }

  return (
    <form onSubmit={handleSubmit} className="rounded-xl border border-border bg-card">
      <div className="border-b border-border px-5 py-4">
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="text-lg font-semibold text-foreground">{t("questions.title")}</h2>
          <span className="text-sm text-muted-foreground">
            {t("questions.round", { round, max: MAX_ROUNDS })}
          </span>
        </div>
        <p className="mt-1 text-sm text-muted-foreground">{t("questions.intro")}</p>
      </div>

      <ol className="divide-y divide-border">
        {questions.map((q, i) => {
          const inputId = `answer-${i}`;
          return (
            <li key={q.field} className="flex flex-col gap-3 px-5 py-4">
              <label htmlFor={inputId} className="leading-6 text-foreground">
                {q.text}
              </label>
              {q.options.length > 0 && (
                <div role="group" aria-label={q.text} className="flex flex-wrap gap-2">
                  {q.options.map((option) => {
                    const selected = values[i] === option;
                    return (
                      <button
                        key={option}
                        type="button"
                        aria-pressed={selected}
                        disabled={pending}
                        onClick={() => setValue(i, selected ? "" : option)}
                        className={cn(
                          "rounded-md border px-3 py-1.5 text-sm transition-colors disabled:opacity-50",
                          selected
                            ? "border-brand bg-brand/10 text-foreground"
                            : "border-border text-muted-foreground hover:bg-surface-2 hover:text-foreground",
                        )}
                      >
                        {option}
                      </button>
                    );
                  })}
                </div>
              )}
              <Input
                id={inputId}
                value={values[i]}
                maxLength={1000}
                disabled={pending}
                onChange={(event) => setValue(i, event.target.value)}
                placeholder={q.options.length > 0 ? t("questions.otherPlaceholder") : t("questions.placeholder")}
              />
            </li>
          );
        })}
      </ol>

      <div className="flex flex-col-reverse gap-3 border-t border-border px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
        <Button type="button" variant="ghost" onClick={onStartOver} disabled={pending}>
          {t("startOver")}
        </Button>
        <Button type="submit" size="lg" className="h-10 px-5" disabled={pending} aria-disabled={pending}>
          {pending && <Spinner />}
          {pending ? t("questions.pending") : t("questions.submit")}
        </Button>
      </div>
    </form>
  );
}
