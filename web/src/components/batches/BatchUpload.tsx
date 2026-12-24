"use client";

import { useRef, useState } from "react";
import { useLocale, useTranslations } from "next-intl";
import { ArrowRightIcon, CircleAlertIcon, CircleCheckIcon, FileTextIcon, InfoIcon, UploadIcon, XIcon } from "lucide-react";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Spinner } from "@/components/ui/spinner";
import { Link } from "@/i18n/navigation";
import type { BatchCriteriaSet } from "@sra/agents/batch-criteria";
import { checkBatchFile, filesThatFit, MAX_BATCH_FILES, MAX_BATCH_NAME_CHARS } from "@/lib/batches/access";
import { checkCriteriaDraft, initialCriteriaDraft, type CriteriaDraft } from "@/lib/batches/criteria-draft";
import { readEvents, type BatchError, type BatchErrorBody, type CreateBatchResponse } from "@/lib/batches/types";
import { DOCUMENT_ACCEPT } from "@/lib/documents/types";
import { cn } from "@/lib/utils";
import { CriteriaEditor, CriteriaSummary } from "./CriteriaEditor";
import MarketRegionSelect, { DEFAULT_FORM_REGION } from "@/components/MarketRegionSelect";
import type { MarketRegion } from "@sra/shared";

// Toplu yükleme: grup adı + değerlendirme kriterleri (CriteriaEditor) + en fazla 10 belge.
// Kriter seti grup açılırken gönderilir ve sonra değişmez; mevcut gruba belge
// eklerken set salt okunur gösterilir (CriteriaSummary). Her dosya TEK TEK, kendi
// isteğiyle gönderilir (Vercel'in ≈4,5 MB istek sınırı): /api/batches/[id]/documents.
// Sunucu özeti ve ön elemeyi aynı anda çalıştırır, durumu akışla bildirir:
// okunuyor -> özetlendi -> puanlandı. Dosya sunucuda saklanmaz.
// Dosyalar sırayla gider (Flash'ın dakikalık ücretsiz kotası); bir dosyadaki
// hata diğerlerini durdurmaz.

type FileStatus = "waiting" | "reading" | "summarized" | "scored" | "error";
type Item = { key: string; file: File; status: FileStatus; error?: BatchError; reason?: string; score?: number };

async function postJson<T>(url: string, init: RequestInit): Promise<T | { status: "error"; error: BatchError }> {
  try {
    const response = await fetch(url, init);
    // Barındırma katmanının boyut reddi JSON değildir
    if (response.status === 413) return { status: "error", error: "tooLarge" };
    return ((await response.json().catch(() => null)) as T | null) ?? { status: "error", error: "createFailed" };
  } catch {
    return { status: "error", error: "createFailed" };
  }
}

type Existing = { id: string; name: string; count: number; criteria: BatchCriteriaSet | null };

/** defaultRegion: kurum üyesinde kurumun pazar bölgesi */
export default function BatchUpload({ existing, defaultRegion = DEFAULT_FORM_REGION }: { existing: Existing | null; defaultRegion?: MarketRegion }) {
  const t = useTranslations("Batches");
  const locale = useLocale();
  const inputRef = useRef<HTMLInputElement>(null);
  const [name, setName] = useState("");
  const [criteria, setCriteria] = useState<CriteriaDraft>(initialCriteriaDraft);
  // Grubun hedef pazar bölgesi: grup açılırken gönderilir, sonra değişmez
  const [region, setRegion] = useState<MarketRegion>(defaultRegion);
  const [items, setItems] = useState<Item[]>([]);
  const [batchId, setBatchId] = useState<string | null>(existing?.id ?? null);
  const [running, setRunning] = useState(false);
  const [finished, setFinished] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);

  const room = MAX_BATCH_FILES - (existing?.count ?? 0);
  const update = (key: string, patch: Partial<Item>) =>
    setItems((current) => current.map((item) => (item.key === key ? { ...item, ...patch } : item)));

  function add(files: FileList | null | undefined) {
    if (!files?.length || running || finished) return;
    const incoming = Array.from(files);
    const fit = filesThatFit(existing?.count ?? 0, items.length, incoming.length);
    setFormError(fit < incoming.length ? t("new.tooManyFiles", { max: room }) : null);
    const accepted = incoming.slice(0, fit).map((file, i) => {
      const problem = checkBatchFile(file.name, file.size);
      return {
        key: `${Date.now()}-${i}-${file.name}`,
        file,
        status: problem ? ("error" as const) : ("waiting" as const),
        error: problem ?? undefined,
      };
    });
    setItems((current) => [...current, ...accepted]);
    if (inputRef.current) inputRef.current.value = "";
  }

  async function processItem(id: string, item: Item) {
    update(item.key, { status: "reading" });
    const body = new FormData();
    body.append("file", item.file);
    body.append("locale", locale);
    try {
      const response = await fetch(`/api/batches/${id}/documents`, { method: "POST", body });
      // Barındırma katmanının boyut reddi JSON değildir
      if (response.status === 413) return update(item.key, { status: "error", error: "tooLarge" });
      // Okuma öncesi hatalar (erişim, tür, boyut, grup dolu) normal JSON yanıttır
      if (!response.ok || !response.body || !response.headers.get("content-type")?.includes("ndjson")) {
        const error = (await response.json().catch(() => null)) as BatchErrorBody | null;
        // JSON değilse barındırma katmanının hatası (ör. 504): sunucu kodu yanıt vermedi
        if (!error?.error) console.warn("[batches] belge isteği JSON olmayan yanıt", response.status);
        return update(item.key, { status: "error", error: error?.error ?? "connectionLost" });
      }
      const done = await readEvents(response.body, (event) => {
        if (event.type === "summarized") update(item.key, { status: "summarized" });
      });
      // Akış sonuç olmadan bitti: bağlantı koptu (sunucu kaydı yazmış olabilir)
      if (!done) return update(item.key, { status: "error", error: "connectionLost" });
      if (done.status === "error") return update(item.key, { status: "error", error: done.error, reason: done.reason });
      update(item.key, { status: "scored", score: done.prescreen.score });
    } catch (error) {
      console.warn("[batches] belge isteği ağ hatası", error instanceof Error ? error.name : "?");
      update(item.key, { status: "error", error: "connectionLost" });
    }
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (running) return;
    if (!batchId && !name.trim()) return setFormError(t("new.nameRequired"));
    const criteriaCheck = checkCriteriaDraft(criteria);
    if (!batchId && !criteriaCheck.ok) return setFormError(t(`criteria.errors.${criteriaCheck.error}`));
    const queue = items.filter((item) => item.status === "waiting");
    if (queue.length === 0) return setFormError(t("new.noFiles"));
    setFormError(null);
    setRunning(true);
    try {
      let id = batchId;
      if (!id) {
        const created = await postJson<CreateBatchResponse>("/api/batches", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: name.trim(), criteria: criteriaCheck.ok ? criteriaCheck.set : undefined, market_region: region }),
        });
        if (created.status === "error") return setFormError(t(`errors.${created.error}`, { max: MAX_BATCH_FILES }));
        id = created.id;
        setBatchId(id);
      }
      // Sırayla: aynı anda tek istek (sunucu ve model kotası için)
      for (const item of queue) await processItem(id, item);
      setFinished(true);
    } finally {
      setRunning(false);
    }
  }

  const ok = items.filter((i) => i.status === "scored").length;
  const failed = items.filter((i) => i.status === "error").length;

  return (
    <form onSubmit={submit} className="flex flex-col gap-4">
      <Alert role="note">
        <InfoIcon aria-hidden="true" />
        <AlertDescription>
          <span className="font-medium text-foreground">{t("basisNote")}.</span> {t("new.noQa")}
        </AlertDescription>
      </Alert>

      <div className="rounded-xl border border-border bg-card">
        <div className="flex flex-col gap-5 px-5 py-5">
          {!existing && (
            <div className="flex flex-col gap-2">
              <Label htmlFor="batch-name">{t("new.name")}</Label>
              <Input
                id="batch-name"
                value={name}
                maxLength={MAX_BATCH_NAME_CHARS}
                placeholder={t("new.namePlaceholder")}
                disabled={running || Boolean(batchId)}
                onChange={(event) => setName(event.target.value)}
              />
            </div>
          )}

          {!existing && (
            <MarketRegionSelect id="batch-region" value={region} onChange={setRegion} disabled={running || Boolean(batchId)} />
          )}

          {existing ? (
            <CriteriaSummary criteria={existing.criteria} />
          ) : (
            <CriteriaEditor draft={criteria} disabled={running || Boolean(batchId)} onChange={setCriteria} />
          )}

          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium text-foreground">{t("new.files")}</span>
            <label
              htmlFor="batch-files"
              onDragOver={(event) => {
                event.preventDefault();
                if (!running) setDragging(true);
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={(event) => {
                event.preventDefault();
                setDragging(false);
                add(event.dataTransfer.files);
              }}
              className={cn(
                "flex cursor-pointer flex-col items-center gap-2 rounded-lg border-2 border-dashed border-border px-5 py-8 text-center transition-colors hover:bg-surface-2",
                "has-[input:focus-visible]:border-ring has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-ring/30",
                dragging && "border-brand bg-brand/5",
                (running || finished) && "pointer-events-none opacity-60",
              )}
            >
              <UploadIcon aria-hidden="true" className="size-6 text-muted-foreground" />
              <span className="text-sm text-foreground">
                <span className="font-medium text-brand underline-offset-4 hover:underline">{t("new.choose")}</span> {t("new.drop")}
              </span>
              <span className="text-sm text-muted-foreground">{t("new.formats", { max: room })}</span>
              <input
                ref={inputRef}
                id="batch-files"
                type="file"
                multiple
                accept={DOCUMENT_ACCEPT}
                className="sr-only"
                disabled={running || finished}
                onChange={(event) => add(event.target.files)}
              />
            </label>
            <span className="text-sm text-muted-foreground" aria-live="polite">
              {t("new.count", { count: items.length, max: room })}
            </span>
          </div>

          {items.length > 0 && (
            <ul className="flex flex-col gap-2" aria-live="polite">
              {items.map((item) => (
                <li key={item.key} className="flex items-center gap-3 rounded-lg border border-border px-3 py-2">
                  <FileTextIcon aria-hidden="true" className="size-4 shrink-0 text-muted-foreground" />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm text-foreground" title={item.file.name}>
                      {item.file.name}
                    </span>
                    {item.status === "error" && item.error && (
                      <span className="block text-sm text-destructive">
                        {item.reason ?? t(`errors.${item.error}`, { max: MAX_BATCH_FILES })}
                      </span>
                    )}
                  </span>
                  <StatusBadge status={item.status} score={item.score} label={t(`new.status.${item.status}`)} />
                  {item.status !== "scored" && !running && !finished && (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon-sm"
                      onClick={() => setItems((current) => current.filter((i) => i.key !== item.key))}
                      aria-label={t("new.remove", { name: item.file.name })}
                    >
                      <XIcon aria-hidden="true" />
                    </Button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="flex flex-col gap-3 border-t border-border px-5 py-3 sm:flex-row sm:items-center sm:justify-end">
          {finished && batchId ? (
            <>
              <p className="text-sm text-muted-foreground sm:mr-auto">{t("new.done", { ok, failed })}</p>
              <Link href={`/batches/${batchId}`} className={cn(buttonVariants({ size: "lg" }), "h-10 px-5")}>
                {t("new.openBatch")}
                <ArrowRightIcon aria-hidden="true" />
              </Link>
            </>
          ) : (
            <Button type="submit" size="lg" className="h-10 shrink-0 px-5" disabled={running || items.every((i) => i.status !== "waiting")}>
              {running && <Spinner />}
              {running ? t("new.pending") : t("new.submit")}
            </Button>
          )}
        </div>
      </div>

      {formError && (
        <Alert variant="destructive" aria-live="polite">
          <AlertDescription>{formError}</AlertDescription>
        </Alert>
      )}
    </form>
  );
}

function StatusBadge({ status, score, label }: { status: FileStatus; score?: number; label: string }) {
  const busy = status === "reading" || status === "summarized";
  return (
    <span
      className={cn(
        "inline-flex shrink-0 items-center gap-1.5 text-sm",
        status === "error" ? "text-destructive" : status === "scored" ? "text-foreground" : "text-muted-foreground",
      )}
    >
      {busy && <Spinner />}
      {status === "scored" && <CircleCheckIcon aria-hidden="true" className="size-4" />}
      {status === "error" && <CircleAlertIcon aria-hidden="true" className="size-4" />}
      {label}
      {status === "scored" && score !== undefined && <span className="tabular-nums">· {score}/100</span>}
    </span>
  );
}
