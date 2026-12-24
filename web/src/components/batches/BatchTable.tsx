"use client";

import { useEffect, useMemo, useState } from "react";
import { useTranslations } from "next-intl";
import { DownloadIcon, InfoIcon, PlayIcon } from "lucide-react";
import ScoreMeter from "@/components/ScoreMeter";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { Link, useRouter } from "@/i18n/navigation";
import { DEFAULT_SCAN_SELECTION, MAX_SCAN_SELECTION } from "@/lib/batches/access";
import type { BatchCriteriaSet } from "@sra/agents/batch-criteria";
import {
  criteriaColumns,
  defaultSelection,
  hasCustomColumns,
  sortRows,
  toCsv,
  toggleSelection,
  type BatchRow,
  type BatchRowStatus,
  type SortKey,
} from "@/lib/batches/table";
import type { BatchError, BatchScanResponse } from "@/lib/batches/types";
import { cn } from "@/lib/utils";
import { useCriteriaText } from "./useCriteriaText";

// Grup tablosu: ön eleme puanına göre sıralı (kaynaklı puana göre de sıralanabilir).
// Kriter sütunları grubun kriter setinden (evaluation_batches.criteria); başlıkta
// önem derecesi, tablonun üstünde set ve formül. null set: eski grup (6 hazır kriter).
// En fazla 5 fikir seçilip kaynaklı ön tarama başlatılır (varsayılan: ilk 3).
// "Detaylı rapor" mevcut karar akışını (accept) kullanır. Tarama sürerken tablo
// kendiliğinden yenilenir (router.refresh; veriler sunucuda RLS ile okunur).

const ACTIVE: ReadonlySet<BatchRowStatus> = new Set(["scanQueued", "scanRunning", "deepRunning"]);
const REFRESH_MS = 20_000;

/** readOnly: kurum üyesi başkasının grubunu görüyor (tarama / detaylı rapor başlatılamaz; sunucu da reddeder) */
export default function BatchTable({
  batchId,
  rows,
  criteria,
  readOnly = false,
}: {
  batchId: string;
  rows: BatchRow[];
  criteria: BatchCriteriaSet | null;
  readOnly?: boolean;
}) {
  const t = useTranslations("Batches");
  const text = useCriteriaText();
  const columns = useMemo(() => criteriaColumns(criteria), [criteria]);
  const router = useRouter();
  const [sortKey, setSortKey] = useState<SortKey>("prescreen");
  const [selected, setSelected] = useState<string[]>(() => defaultSelection(rows));
  const [pending, setPending] = useState<"scan" | string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const sorted = useMemo(() => sortRows(rows, sortKey), [rows, sortKey]);
  const hasSourced = rows.some((row) => row.sourcedScore !== null);
  const active = rows.some((row) => ACTIVE.has(row.status));
  // Yenilemede artık taranamayan fikirler seçimden düşer
  const selectable = useMemo(() => new Set(rows.filter((r) => r.canScan).map((r) => r.ideaId)), [rows]);
  const validSelection = selected.filter((id) => selectable.has(id));

  useEffect(() => {
    if (!active) return;
    const timer = setInterval(() => router.refresh(), REFRESH_MS);
    return () => clearInterval(timer);
  }, [active, router]);

  const errorText = (code: BatchError | "acceptFailed") => t(`errors.${code}`, { max: MAX_SCAN_SELECTION });

  async function startScan() {
    if (validSelection.length === 0) return setError(errorText("emptySelection"));
    setPending("scan");
    setError(null);
    setMessage(null);
    try {
      const response = await fetch(`/api/batches/${batchId}/scan`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ideaIds: validSelection }),
      });
      const result = (await response.json().catch(() => null)) as BatchScanResponse | null;
      if (!result || result.status === "error") return setError(errorText(result?.error ?? "scanFailed"));
      setSelected([]);
      setMessage(t("detail.scanStarted"));
      router.refresh();
    } catch {
      setError(errorText("scanFailed"));
    } finally {
      setPending(null);
    }
  }

  async function accept(row: BatchRow) {
    if (!row.preliminaryReportId) return;
    setPending(row.ideaId);
    setError(null);
    try {
      // Mevcut karar akışı: decisions + ideas.status "accepted" + "deep" iş
      const response = await fetch(`/api/ideas/${row.ideaId}/decision`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ choice: "accept", reportId: row.preliminaryReportId }),
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        const code = body?.error === "globalLimit" ? "globalLimit" : body?.error?.startsWith("org") ? "orgLimit" : "acceptFailed";
        return setError(errorText(code));
      }
      router.refresh();
    } catch {
      setError(errorText("acceptFailed"));
    } finally {
      setPending(null);
    }
  }

  function downloadCsv() {
    const csv = toCsv(sorted, columns, {
      rank: t("table.rank"),
      title: t("table.title"),
      fileName: t("table.fileName"),
      prescreenScore: t("table.prescreen"),
      sourcedScore: t("table.sourced"),
      criterion: text.header,
      flags: t("table.flags"),
      status: t("table.status"),
      statuses: Object.fromEntries(
        (["prescreened", "scanQueued", "scanRunning", "scanned", "scanFailed", "deepRunning", "fullReady", "archived"] as const).map((s) => [
          s,
          t(`table.statuses.${s}`),
        ]),
      ) as Record<BatchRowStatus, string>,
      basisNote: t("basisNote"),
      formulaNote: text.formulaNote(columns),
    });
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a");
    link.href = url;
    link.download = `${t("detail.csvName")}-${batchId.slice(0, 8)}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="flex flex-col gap-4">
      <Alert role="note">
        <InfoIcon aria-hidden="true" />
        <AlertDescription>
          <span className="font-medium text-foreground">{t("basisNote")}.</span> {t("basisDetail")}
        </AlertDescription>
      </Alert>

      <p className="text-sm text-muted-foreground">
        <span className="font-medium text-foreground">{t("criteria.title")}:</span> {text.formulaNote(columns)}
      </p>

      <div className="flex flex-wrap items-center gap-3">
        {!readOnly && (
          <>
            <Button size="lg" className="h-10 px-4" onClick={() => void startScan()} disabled={pending !== null || validSelection.length === 0}>
              {pending === "scan" ? <Spinner /> : <PlayIcon aria-hidden="true" />}
              {pending === "scan" ? t("detail.starting") : t("detail.startScan")}
            </Button>
            <span className="text-sm text-muted-foreground" aria-live="polite">
              {t("detail.selection", { count: validSelection.length, max: MAX_SCAN_SELECTION })}
            </span>
          </>
        )}
        <div className="ml-auto flex items-center gap-2">
          <label htmlFor="batch-sort" className="text-sm text-muted-foreground">
            {t("table.sortBy")}
          </label>
          <select
            id="batch-sort"
            value={sortKey}
            onChange={(event) => setSortKey(event.target.value as SortKey)}
            className="h-9 rounded-lg border border-border bg-card px-2 text-sm text-foreground"
          >
            <option value="prescreen">{t("table.sortPrescreen")}</option>
            <option value="sourced" disabled={!hasSourced}>
              {t("table.sortSourced")}
            </option>
          </select>
          <Button variant="outline" size="lg" className="bg-card" onClick={downloadCsv}>
            <DownloadIcon aria-hidden="true" />
            {t("detail.csv")}
          </Button>
        </div>
      </div>
      <p className="text-sm text-muted-foreground">
        {t("detail.selectionHint", { max: MAX_SCAN_SELECTION, default: DEFAULT_SCAN_SELECTION })}
      </p>
      <p className="text-sm text-muted-foreground">
        {t("detail.notStatedLegend")}
        {hasCustomColumns(columns) && ` ${t("criteria.notStatedCustom")}`}
      </p>

      {message && (
        <Alert aria-live="polite">
          <AlertDescription>{message}</AlertDescription>
        </Alert>
      )}
      {active && !message && <p className="text-sm text-muted-foreground">{t("detail.running")}</p>}
      {error && (
        <Alert variant="destructive" aria-live="polite">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <div className="overflow-x-auto rounded-xl border border-border bg-card">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">{t("table.caption")}</caption>
          <thead className="border-b border-border text-muted-foreground">
            <tr>
              <th scope="col" className="px-3 py-2 font-medium">
                <span className="sr-only">{t("table.select")}</span>
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                #
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                {t("table.title")}
              </th>
              <th scope="col" className="px-3 py-2 font-medium whitespace-nowrap">
                {t("table.prescreen")}
              </th>
              <th scope="col" className="px-3 py-2 font-medium whitespace-nowrap">
                {t("table.sourced")}
              </th>
              {columns.map((c) => (
                <th
                  key={c.key}
                  scope="col"
                  className="max-w-40 px-2 py-2 text-center font-medium"
                  title={c.custom ? t("criteria.customHint", { description: c.custom.description }) : undefined}
                >
                  <span className="block truncate">{text.name(c)}</span>
                  <span className="block text-xs font-normal whitespace-nowrap">
                    {c.importance !== null
                      ? t("criteria.importanceShort", { importance: c.importance })
                      : t("criteria.weightShort", { weight: c.legacyWeightPct ?? 0 })}
                  </span>
                </th>
              ))}
              <th scope="col" className="px-3 py-2 font-medium">
                {t("table.flags")}
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                {t("table.status")}
              </th>
              <th scope="col" className="px-3 py-2 font-medium">
                <span className="sr-only">{t("table.actions")}</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {sorted.map((row, index) => {
              const isSelected = validSelection.includes(row.ideaId);
              const reportId = row.fullReportId ?? row.preliminaryReportId;
              return (
                <tr key={row.ideaId} className={cn(isSelected && "bg-brand/5")}>
                  <td className="px-3 py-2">
                    {row.canScan && !readOnly && (
                      <input
                        type="checkbox"
                        className="size-4 accent-[var(--brand)]"
                        checked={isSelected}
                        disabled={pending !== null || (!isSelected && validSelection.length >= MAX_SCAN_SELECTION)}
                        aria-label={t("table.selectRow", { title: row.title })}
                        onChange={() => setSelected(toggleSelection(validSelection, row.ideaId))}
                      />
                    )}
                  </td>
                  <td className="px-3 py-2 tabular-nums text-muted-foreground">{index + 1}</td>
                  <td className="max-w-56 px-3 py-2">
                    <span className="block truncate font-medium text-foreground" title={row.title}>
                      {row.title}
                    </span>
                    {row.fileName && (
                      <span className="block truncate text-xs text-muted-foreground" title={row.fileName}>
                        {row.fileName}
                      </span>
                    )}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {row.prescreenScore === null ? t("table.none") : <ScoreMeter score={row.prescreenScore} size="sm" />}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {row.sourcedScore === null ? t("table.none") : <ScoreMeter score={row.sourcedScore} size="sm" />}
                  </td>
                  {columns.map((c) => {
                    const item = row.criteria[c.key];
                    const label = item ? t("table.rationale", { criterion: text.name(c), value: item.value, rationale: item.rationale }) : undefined;
                    return (
                      <td
                        key={c.key}
                        className={cn("px-2 py-2 text-center tabular-nums", item?.stated === false && "text-muted-foreground")}
                        title={label}
                      >
                        {item ? (
                          <>
                            {/* Belgede belirtilmemiş: sabit puan (hazır: NOT_STATED_VALUE, özel: 2), soluk ve "*" ile */}
                            <span aria-hidden="true">
                              {item.value}
                              {item.stated === false && "*"}
                            </span>
                            <span className="sr-only">{label}</span>
                          </>
                        ) : (
                          t("table.none")
                        )}
                      </td>
                    );
                  })}
                  <td className="max-w-64 px-3 py-2">
                    {row.flags.length === 0 ? (
                      <span className="text-muted-foreground">{t("table.none")}</span>
                    ) : (
                      <ul className="flex flex-wrap gap-1">
                        {row.flags.map((flag) => (
                          <li key={flag} className="rounded-md border border-score-weak/40 px-1.5 py-0.5 text-xs text-foreground">
                            {flag}
                          </li>
                        ))}
                      </ul>
                    )}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap text-muted-foreground">{t(`table.statuses.${row.status}`)}</td>
                  <td className="px-3 py-2">
                    <div className="flex items-center gap-2 whitespace-nowrap">
                      {/* Salt okunurda (başkasının kurum grubu) fikir sayfası sahibine özel: sadece rapor açılır */}
                      {(reportId || !readOnly) && (
                        <Link
                          href={reportId ? `/reports/${reportId}` : `/ideas/${row.ideaId}`}
                          className="text-brand underline-offset-4 hover:underline"
                        >
                          {reportId ? t("table.openReport") : t("table.openIdea")}
                        </Link>
                      )}
                      {row.canAccept && !readOnly && (
                        <Button size="sm" variant="outline" disabled={pending !== null} onClick={() => void accept(row)}>
                          {pending === row.ideaId && <Spinner />}
                          {pending === row.ideaId ? t("table.accepting") : t("table.accept")}
                        </Button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
