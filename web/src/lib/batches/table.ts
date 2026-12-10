import type { Prescreen, PrescreenCriterion } from "@sra/agents";
import { SCORE_CRITERIA } from "@sra/agents/score";
import type { Criterion } from "@sra/shared";
import { DEFAULT_SCAN_SELECTION, MAX_SCAN_SELECTION } from "./access.ts";

// Toplu değerlendirme tablosu (saf; test edilir, tarayıcıda da kullanılır):
// veritabanı satırlarını tablo satırına çevirme, sıralama, seçim kuralları, CSV.

/** Kriter sırası: puan formülüyle aynı (packages/agents/src/score.ts) */
export const CRITERIA: readonly Criterion[] = SCORE_CRITERIA;

export type BatchRowStatus =
  | "prescreened" // ön eleme bitti, kaynaklı tarama yok
  | "scanQueued"
  | "scanRunning"
  | "scanned" // ön rapor (kaynaklı puan) hazır
  | "scanFailed" // tarama bitti ama ön rapor yok
  | "deepRunning"
  | "fullReady"
  | "archived";

export type BatchRow = {
  ideaId: string;
  title: string;
  fileName: string | null;
  createdAt: string;
  /** Belgeye dayalı ön eleme (kaynaklı değil); yoksa null */
  prescreenScore: number | null;
  criteria: Partial<Record<Criterion, PrescreenCriterion>>;
  flags: string[];
  /** Kaynaklı ön taramanın kodla hesaplanan puanı (reports.score); yoksa null */
  sourcedScore: number | null;
  status: BatchRowStatus;
  /** Kaynaklı tarama başlatılabilir mi (hiç tarama işi yok) */
  canScan: boolean;
  /** Detaylı rapor istenebilir mi: ön rapor hazır, fikir taslak */
  canAccept: boolean;
  preliminaryReportId: string | null;
  fullReportId: string | null;
};

// ---------- Veritabanı satırı -> tablo satırı ----------

type JobRow = { id: string; type: string; status: string; created_at: string };
type ReportRow = { id: string; kind: string; score: number | string | null; job_id?: string | null; created_at: string };
type VersionRow = { id: string; version_no: number; jobs?: JobRow[] | null; reports?: ReportRow[] | null };

export type BatchIdeaRow = {
  id: string;
  title: string;
  status: string;
  source_file_name: string | null;
  prescreen: unknown;
  created_at: string;
  idea_versions: VersionRow[] | null;
};

/** Sayfanın okuduğu sütunlar (RLS: kullanıcının kendi fikirleri) */
export const BATCH_IDEA_COLUMNS =
  "id, title, status, source_file_name, prescreen, created_at, idea_versions ( id, version_no, jobs ( id, type, status, created_at ), reports ( id, kind, score, created_at ) )";

const TERMINAL = new Set(["done", "partial", "failed"]);
const newest = <T extends { created_at: string }>(items: readonly T[]) =>
  [...items].sort((a, b) => b.created_at.localeCompare(a.created_at))[0];

const toNumber = (value: number | string | null | undefined) => {
  if (value === null || value === undefined) return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
};

/** jsonb'den gelen ön elemeyi temkinli okur (eski/bozuk satır tabloyu kırmasın). */
export function readPrescreen(value: unknown): Pick<Prescreen, "score" | "criteria" | "flags"> | null {
  if (!value || typeof value !== "object") return null;
  const p = value as Partial<Prescreen>;
  if (typeof p.score !== "number" || !Array.isArray(p.criteria)) return null;
  return { score: p.score, criteria: p.criteria, flags: Array.isArray(p.flags) ? p.flags : [] };
}

export function toBatchRow(idea: BatchIdeaRow): BatchRow {
  const versions = [...(idea.idea_versions ?? [])].sort((a, b) => b.version_no - a.version_no);
  const latest = versions[0];
  const jobs = latest?.jobs ?? [];
  const reports = latest?.reports ?? [];
  const scan = newest(jobs.filter((j) => j.type === "scan"));
  const deep = newest(jobs.filter((j) => j.type === "deep"));
  const preliminary = newest(reports.filter((r) => r.kind === "preliminary"));
  const full = newest(reports.filter((r) => r.kind === "full"));
  const prescreen = readPrescreen(idea.prescreen);

  let status: BatchRowStatus;
  if (full) status = "fullReady";
  else if (deep && !TERMINAL.has(deep.status)) status = "deepRunning";
  else if (idea.status === "archived" || idea.status === "rejected") status = "archived";
  else if (preliminary) status = "scanned";
  else if (!scan) status = "prescreened";
  else if (scan.status === "queued") status = "scanQueued";
  else if (!TERMINAL.has(scan.status)) status = "scanRunning";
  else status = "scanFailed";

  return {
    ideaId: idea.id,
    title: idea.title,
    fileName: idea.source_file_name,
    createdAt: idea.created_at,
    prescreenScore: prescreen?.score ?? null,
    criteria: Object.fromEntries((prescreen?.criteria ?? []).map((c) => [c.criterion, c])),
    flags: prescreen?.flags ?? [],
    sourcedScore: toNumber(preliminary?.score),
    status,
    canScan: !scan && idea.status === "draft",
    canAccept: Boolean(preliminary) && idea.status === "draft" && !deep,
    preliminaryReportId: preliminary?.id ?? null,
    fullReportId: full?.id ?? null,
  };
}

// ---------- Sıralama ----------

export type SortKey = "prescreen" | "sourced";

/**
 * Puana göre azalan. Puanı olmayan satırlar en sonda. "sourced": kaynaklı puanı
 * olanlar önce (kendi aralarında kaynaklı puana göre), sonra diğerleri ön eleme
 * puanına göre. Eşitlikte ön eleme puanı, sonra yüklenme sırası.
 */
export function sortRows(rows: readonly BatchRow[], key: SortKey): BatchRow[] {
  const desc = (a: number | null, b: number | null) => (b ?? -1) - (a ?? -1);
  return [...rows].sort((a, b) => {
    if (key === "sourced") {
      const hasA = a.sourcedScore !== null;
      const hasB = b.sourcedScore !== null;
      if (hasA !== hasB) return hasA ? -1 : 1;
      const bySourced = desc(a.sourcedScore, b.sourcedScore);
      if (bySourced) return bySourced;
    }
    return desc(a.prescreenScore, b.prescreenScore) || a.createdAt.localeCompare(b.createdAt);
  });
}

// ---------- Seçim ----------

/** Varsayılan seçim: ön eleme puanına göre ilk 3 taranabilir fikir. */
export function defaultSelection(rows: readonly BatchRow[]): string[] {
  return sortRows(rows, "prescreen")
    .filter((row) => row.canScan && row.prescreenScore !== null)
    .slice(0, DEFAULT_SCAN_SELECTION)
    .map((row) => row.ideaId);
}

/** Seçime ekle/çıkar; en fazla MAX_SCAN_SELECTION (doluysa ekleme yapılmaz). */
export function toggleSelection(selected: readonly string[], ideaId: string): string[] {
  if (selected.includes(ideaId)) return selected.filter((id) => id !== ideaId);
  if (selected.length >= MAX_SCAN_SELECTION) return [...selected];
  return [...selected, ideaId];
}

export type SelectionCheck = { ok: true; ideaIds: string[] } | { ok: false; error: "emptySelection" | "tooMany" | "duplicate" };

/** Sunucuda: istekteki seçim kurallara uyuyor mu (1..5, tekrarsız). */
export function checkSelection(ideaIds: readonly string[]): SelectionCheck {
  if (ideaIds.length === 0) return { ok: false, error: "emptySelection" };
  if (new Set(ideaIds).size !== ideaIds.length) return { ok: false, error: "duplicate" };
  if (ideaIds.length > MAX_SCAN_SELECTION) return { ok: false, error: "tooMany" };
  return { ok: true, ideaIds: [...ideaIds] };
}

// ---------- CSV ----------

export type CsvLabels = {
  rank: string;
  title: string;
  fileName: string;
  prescreenScore: string;
  sourcedScore: string;
  criteria: Record<Criterion, string>;
  flags: string;
  status: string;
  statuses: Record<BatchRowStatus, string>;
  basisNote: string;
};

/** Excel'in formül olarak çalıştırmasın diye (=, +, -, @ ile başlayan hücre) başına ' eklenir. */
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  let text = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/** Tablo -> CSV (UTF-8 BOM ile; Excel Türkçe karakterleri doğru açsın). */
export function toCsv(rows: readonly BatchRow[], labels: CsvLabels): string {
  const header = [
    labels.rank,
    labels.title,
    labels.fileName,
    labels.prescreenScore,
    labels.sourcedScore,
    ...CRITERIA.map((c) => labels.criteria[c]),
    labels.flags,
    labels.status,
  ];
  const lines = rows.map((row, i) =>
    [
      i + 1,
      row.title,
      row.fileName,
      row.prescreenScore,
      row.sourcedScore,
      ...CRITERIA.map((c) => row.criteria[c]?.value ?? null),
      row.flags.join(" | "),
      labels.statuses[row.status],
    ]
      .map(csvCell)
      .join(","),
  );
  return `\uFEFF${[csvCell(labels.basisNote), header.map(csvCell).join(","), ...lines].join("\r\n")}\r\n`;
}
