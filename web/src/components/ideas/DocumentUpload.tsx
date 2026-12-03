"use client";

import { useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { FileTextIcon, TriangleAlertIcon, UploadIcon, XIcon } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import {
  DOCUMENT_ACCEPT,
  hasDocumentExtension,
  MAX_DOCUMENT_BYTES,
  type DocumentError,
  type DocumentSummaryResponse,
} from "@/lib/documents/types";
import { cn } from "@/lib/utils";

// "Belge yükle" sekmesi: başvuru belgesi (PDF / DOCX / TXT, en fazla 10 MB)
// POST /api/ideas/document'e gider; sunucu metni bellekte çıkarıp tek model
// çağrısıyla özetler. Dosya saklanmaz. Sonuç (özet / ret) IdeaFlow'a verilir;
// hatalar burada gösterilir. Tür ve boyut tarayıcıda da kontrol edilir ki
// gereksiz yükleme yapılmasın (asıl kontrol sunucuda).

export type DocumentOutcome = Exclude<DocumentSummaryResponse, { status: "error" }>;

type ErrorState = { code: DocumentError; used?: number; limit?: number };

function localCheck(file: File): DocumentError | null {
  if (!hasDocumentExtension(file.name)) return "unsupportedType";
  if (file.size === 0) return "empty";
  if (file.size > MAX_DOCUMENT_BYTES) return "tooLarge";
  return null;
}

export default function DocumentUpload({
  locale,
  pending,
  run,
  onResult,
}: {
  locale: string;
  pending: boolean;
  /** IdeaFlow'un ortak bekleme durumu (çift gönderimi engeller) */
  run: (task: () => Promise<void>) => void;
  onResult: (outcome: DocumentOutcome) => void;
}) {
  const t = useTranslations("IdeaDocument");
  const inputRef = useRef<HTMLInputElement>(null);
  const [file, setFile] = useState<File | null>(null);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<ErrorState | null>(null);

  function choose(next: File | null | undefined) {
    if (!next) return;
    const problem = localCheck(next);
    setError(problem ? { code: problem } : null);
    setFile(problem ? null : next);
    if (inputRef.current) inputRef.current.value = "";
  }

  function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!file) return setError({ code: "invalidInput" });
    setError(null);
    run(async () => {
      const body = new FormData();
      body.append("file", file);
      body.append("locale", locale);
      try {
        const response = await fetch("/api/ideas/document", { method: "POST", body });
        // Barındırma katmanının boyut reddi JSON değildir (ör. 413)
        if (response.status === 413) return setError({ code: "tooLarge" });
        const result = (await response.json().catch(() => null)) as DocumentSummaryResponse | null;
        if (!result) return setError({ code: "summarizeFailed" });
        if (result.status === "error") return setError({ code: result.error, used: result.used, limit: result.limit });
        onResult(result);
      } catch {
        setError({ code: "summarizeFailed" });
      }
    });
  }

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <div className="rounded-xl border border-border bg-card">
        <div className="flex flex-col gap-4 px-5 py-5">
          <Alert role="note" className="border-score-weak/40">
            <TriangleAlertIcon aria-hidden="true" />
            <AlertDescription id="document-warning">{t("warning")}</AlertDescription>
          </Alert>

          <label
            htmlFor="document-file"
            onDragOver={(event) => {
              event.preventDefault();
              if (!pending) setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(event) => {
              event.preventDefault();
              setDragging(false);
              if (!pending) choose(event.dataTransfer.files[0]);
            }}
            className={cn(
              "flex cursor-pointer flex-col items-center gap-2 rounded-lg border-2 border-dashed border-border px-5 py-8 text-center transition-colors hover:bg-surface-2",
              "has-[input:focus-visible]:border-ring has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-ring/30",
              dragging && "border-brand bg-brand/5",
              pending && "pointer-events-none opacity-60",
            )}
          >
            <UploadIcon aria-hidden="true" className="size-6 text-muted-foreground" />
            <span className="text-sm text-foreground">
              <span className="font-medium text-brand underline-offset-4 hover:underline">{t("choose")}</span> {t("drop")}
            </span>
            <span className="text-sm text-muted-foreground">{t("formats")}</span>
            <input
              ref={inputRef}
              id="document-file"
              name="file"
              type="file"
              accept={DOCUMENT_ACCEPT}
              className="sr-only"
              disabled={pending}
              aria-label={t("label")}
              aria-describedby="document-warning document-privacy"
              onChange={(event) => choose(event.target.files?.[0])}
            />
          </label>

          {file && (
            <div className="flex items-center gap-3 rounded-lg border border-border px-3 py-2">
              <FileTextIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
              <span className="min-w-0 flex-1 truncate text-sm text-foreground" title={file.name}>
                {t("selected", { name: file.name })}
              </span>
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={() => setFile(null)}
                disabled={pending}
                aria-label={t("remove")}
              >
                <XIcon aria-hidden="true" />
              </Button>
            </div>
          )}
        </div>

        <div className="flex flex-col gap-3 border-t border-border px-5 py-3 sm:flex-row sm:items-center sm:justify-between">
          <p id="document-privacy" className="text-sm text-muted-foreground">
            {t("privacy")}
          </p>
          <Button type="submit" size="lg" className="h-10 shrink-0 px-5" disabled={pending || !file} aria-disabled={pending || !file}>
            {pending && <Spinner />}
            {pending ? t("pending") : t("submit")}
          </Button>
        </div>
      </div>

      {error && (
        <Alert variant="destructive" aria-live="polite">
          <AlertDescription>{t(`errors.${error.code}`, { used: error.used ?? 0, limit: error.limit ?? 0 })}</AlertDescription>
        </Alert>
      )}
    </form>
  );
}
