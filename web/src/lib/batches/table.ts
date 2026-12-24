import type { Prescreen, PrescreenCriterion } from "@sra/agents";
import { isCustomCriterion, type BatchCriteriaSet, type CriterionKey } from "@sra/agents/batch-criteria";
import { LEGACY_SCORE_WEIGHTS, SCORE_CRITERIA } from "@sra/agents/score";
import { DEFAULT_SCAN_SELECTION, MAX_SCAN_SELECTION } from "./access.ts";

// Toplu değerlendirme tablosu (saf; test edilir, tarayıcıda da kullanılır):
// veritabanı satırlarını tablo satırına çevirme, kriter sütunları, sıralama,
// seçim kuralları, CSV.

// ---------- Kriter sütunları (grubun kriter setinden) ----------

export type CriterionColumn = {
  key: CriterionKey;
  /** Özel kriterin adı ve açıklaması (kullanıcı metni); hazır kriterde null (adı çeviriden) */
  custom: { name: string; description: string } | null;
  /** 1-5 önem; eski (null) sette null */
  importance: number | null;
  /** Eski formülde toplamdaki payı (%); yeni sette null */
  legacyWeightPct: number | null;
};

/**
 * Tablonun ve CSV'nin kriter sütunları, setin sırasıyla. null set (eski grup):
 * 6 hazır kriter, önem yerine eski sabit ağırlıklar.
 */
export function criteriaColumns(set: BatchCriteriaSet | null): CriterionColumn[] {
  if (!set) {
    return SCORE_CRITERIA.map((key) => ({ key, custom: null, importance: null, legacyWeightPct: Math.round(LEGACY_SCORE_WEIGHTS[key] * 100) }));
  }
  return set.map((c) => ({
    key: c.key,
    custom: isCustomCriterion(c) ? { name: c.name, description: c.description } : null,
    importance: c.importance,
    legacyWeightPct: null,
  }));
}

/** Grupta özel kriter var mı (tablodaki "*" açıklaması için) */
export const hasCustomColumns = (columns: readonly CriterionColumn[]) => columns.some((c) => c.custom !== null);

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
  /** Kriter anahtarına göre (hazır kriter adı ya da custom_1..4) */
  criteria: Partial<Record<CriterionKey, PrescreenCriterion>>;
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
  /** Sütun başlığı (ör. "Pazar · önem 5"); sütunlar criteriaColumns ile */
  criterion: (column: CriterionColumn) => string;
  flags: string;
  status: string;
  statuses: Record<BatchRowStatus, string>;
  basisNote: string;
  /** Grubun kriter seti ve hesap formülü (tek satır) */
  formulaNote: string;
};

/** Excel'in formül olarak çalıştırmasın diye (=, +, -, @ ile başlayan hücre) başına ' eklenir. */
export function csvCell(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  let text = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * Tablo -> CSV (UTF-8 BOM ile; Excel Türkçe karakterleri doğru açsın). İlk iki
 * satır: "kaynaklı değil" notu ve kriter seti / formül; sonra başlık. Kriter
 * sütunları grubun setinden (tabloyla aynı). Özel kriter adları kullanıcı
 * metnidir: csvCell formül hücresini etkisizleştirir.
 */
export function toCsv(rows: readonly BatchRow[], columns: readonly CriterionColumn[], labels: CsvLabels): string {
  const header = [
    labels.rank,
    labels.title,
    labels.fileName,
    labels.prescreenScore,
    labels.sourcedScore,
    ...columns.map((c) => labels.criterion(c)),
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
      ...columns.map((c) => {
        const item = row.criteria[c.key];
        if (!item) return null;
        // Belgede belirtilmemiş: sabit puan, tablodaki gibi "*" ile
        return item.stated === false ? `${item.value}*` : item.value;
      }),
      row.flags.join(" | "),
      labels.statuses[row.status],
    ]
      .map(csvCell)
      .join(","),
  );
  return `\uFEFF${[csvCell(labels.basisNote), csvCell(labels.formulaNote), header.map(csvCell).join(","), ...lines].join("\r\n")}\r\n`;
}
