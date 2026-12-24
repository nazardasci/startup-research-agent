import { scoreBand, type ScoreBand } from "@sra/agents/score";
import {
  AgentOutputSchema,
  PreliminaryReportSchema,
  type AgentName,
  type AgentOutput,
  type PreliminaryReport,
  type Source,
} from "@sra/shared";
import { localizeWithTexts, type ReportLocale } from "../reports/localize.ts";

// İlerleme ekranının saf (React'siz) yardımcıları: veritabanı satırlarını
// normalleştirme, Realtime/yenileme sonuçlarını birleştirme, kart özetleri.

export type JobStatus = "queued" | "running" | "done" | "partial" | "failed";
export type RunStatus = "waiting" | "running" | "done" | "partial" | "failed";

export const AGENTS = ["market", "competitors", "patents", "grants"] as const satisfies readonly AgentName[];

/** Sayfanın ve tarayıcının okuduğu sütunlar (ikisi aynı satır biçimini alsın) */
// Bütçe ve maliyet arayüzde gösterilmez (sınırı worker uygular); bu yüzden okunmaz.
export const JOB_COLUMNS = "id, type, status, created_at, started_at, finished_at";
export const RUN_COLUMNS = "agent, status, output, duration_s, updated_at";
export const REPORT_COLUMNS = "id, job_id, score, content, translations, created_at";

export type JobSnapshot = {
  id: string;
  type: "scan" | "deep";
  status: JobStatus;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
};

export type RunSnapshot = {
  agent: AgentName;
  status: RunStatus;
  output: AgentOutput | null;
  duration_s: number | null;
  updated_at: string;
};

export type Runs = Partial<Record<AgentName, RunSnapshot>>;

const TERMINAL: ReadonlySet<string> = new Set(["done", "partial", "failed"]);
export const isTerminal = (status: string) => TERMINAL.has(status);

/**
 * Sayfanın sunucu verisi (başlık, sürüm geçmişi: puan, bant) yenilenmeli mi: iş bu ekran
 * açıkken bitti (açılışta bitmemişti, şimdi done/partial/failed) ve henüz yenilenmedi.
 * Bir kez true döner (refreshed işaretlenir): yenilemeden gelen yeni props döngü başlatmaz;
 * açılışta zaten bitmiş iş için hiç yenilenmez.
 */
export function shouldRefreshPage(statusAtMount: string, status: string, refreshed: boolean): boolean {
  return !refreshed && !isTerminal(statusAtMount) && isTerminal(status);
}

/** numeric sütunlar PostgREST'ten metin olarak gelebilir */
const num = (value: unknown) => {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
};

export function toJob(row: Record<string, unknown>): JobSnapshot {
  return {
    id: String(row.id),
    type: row.type === "deep" ? "deep" : "scan",
    status: row.status as JobStatus,
    created_at: String(row.created_at),
    started_at: (row.started_at as string | null) ?? null,
    finished_at: (row.finished_at as string | null) ?? null,
  };
}

export function toRun(row: Record<string, unknown>): RunSnapshot | null {
  const agent = AGENTS.find((a) => a === row.agent);
  if (!agent) return null;
  // Bozuk ya da eski biçimli çıktı kartı kırmasın: gösterilmez
  const parsed = row.output == null ? null : AgentOutputSchema.safeParse(row.output);
  return {
    agent,
    status: row.status as RunStatus,
    output: parsed?.success ? parsed.data : null,
    duration_s: row.duration_s == null ? null : num(row.duration_s),
    updated_at: String(row.updated_at),
  };
}

/** Yeni okunan iş durumu: bitmiş bir iş, gecikmiş eski bir okumayla geri "çalışıyor"a dönmesin. */
export function mergeJob(current: JobSnapshot, next: JobSnapshot): JobSnapshot {
  if (next.id !== current.id) return current;
  if (isTerminal(current.status) && !isTerminal(next.status)) return current;
  return next;
}

/** Ajan satırlarını birleştirir; updated_at'i daha eski olan okuma yok sayılır. */
export function mergeRuns(current: Runs, rows: (RunSnapshot | null)[]): Runs {
  const result = { ...current };
  for (const row of rows) {
    if (!row) continue;
    const existing = result[row.agent];
    if (existing && Date.parse(existing.updated_at) > Date.parse(row.updated_at)) continue;
    result[row.agent] = row;
  }
  return result;
}

/** started -> finished (ya da şimdi) arası saniye; başlamamışsa null */
export function elapsedSeconds(startedAt: string | null, finishedAt: string | null, now: number): number | null {
  if (!startedAt) return null;
  const end = finishedAt ? Date.parse(finishedAt) : now;
  return Math.max(0, Math.round((end - Date.parse(startedAt)) / 1000));
}

/** 4 ajan bitti ama iş hâlâ çalışıyor: ana ajan ön raporu yazıyor */
export function isReportPending(job: Pick<JobSnapshot, "status">, runs: Runs): boolean {
  return job.status === "running" && AGENTS.every((a) => runs[a] && isTerminal(runs[a].status));
}

export type ReportSnapshot = {
  id: string;
  job_id: string | null;
  /** Kodun hesapladığı toplam puan (reports.score) */
  score: number;
  band: ScoreBand;
  /** Arayüz dilindeki içerik (çeviri yoksa orijinal) */
  content: PreliminaryReport;
  /** Rapor arayüz dilinde değil ve çevirisi henüz yok */
  needsTranslation: boolean;
  /** Fikir başlığı ve ajan özetlerinin çevirileri (orijinal metin -> çeviri) */
  texts: Record<string, string>;
  created_at: string;
};

/**
 * reports satırı; içerik şemaya uymuyorsa ya da puan yoksa null (kart gösterilmez).
 * locale verilirse içerik o dilde döner (reports.translations önbelleği).
 */
export function toReport(row: Record<string, unknown> | null | undefined, locale?: ReportLocale): ReportSnapshot | null {
  if (!row || row.score == null) return null;
  const parsed = PreliminaryReportSchema.safeParse(row.content);
  if (!parsed.success) return null;
  const local = locale
    ? localizeWithTexts(parsed.data, row.translations, locale, PreliminaryReportSchema)
    : { content: parsed.data, needsTranslation: false, texts: {} };
  const score = num(row.score);
  return {
    id: String(row.id),
    job_id: (row.job_id as string | null) ?? null,
    score,
    band: scoreBand(score),
    content: local.content,
    needsTranslation: local.needsTranslation,
    texts: local.texts,
    created_at: String(row.created_at),
  };
}

/** Kartta gösterilecek süre: bitmişse ölçülen süre, çalışıyorsa son güncellemeden beri */
export function runSeconds(run: RunSnapshot | undefined, now: number | null): number | null {
  if (!run) return null;
  if (run.duration_s != null) return Math.round(run.duration_s);
  if (run.status === "running" && now != null) return elapsedSeconds(run.updated_at, null, now);
  return null;
}

export function splitDuration(seconds: number): { minutes: number; seconds: number } {
  return { minutes: Math.floor(seconds / 60), seconds: seconds % 60 };
}

const MAX_SUMMARY_LINES = 3;
const MAX_SOURCE_LINKS = 4;

const text = (value: unknown) => (typeof value === "string" && value.trim() ? value.trim() : null);
const unique = (values: (string | null)[]) => [...new Set(values.filter((v): v is string => Boolean(v)))];

/**
 * Bitmiş ajan kartındaki 2-3 satırlık özet. Metinler ajan çıktısından aynen
 * alınır (yeni sayı ya da iddia üretilmez): rakip adları, patent numaraları,
 * hibe programları; pazarda ilk bulgular.
 */
export function summaryLines(output: AgentOutput): string[] {
  const names = nameLines(output);
  return (names.length ? names : output.findings.map((f) => f.claim)).slice(0, MAX_SUMMARY_LINES);
}

/** Tablodan gelen özel adlar (rakip, patent, program): çevrilmez */
function nameLines(output: AgentOutput): string[] {
  const rows = output.table ?? [];
  if (output.agent === "competitors") return unique(rows.map((r) => text(r.name)));
  // Eski duyurular (stale) ad listesinde yok; kartta ayrı satırda (staleGrantPrograms)
  if (output.agent === "grants") return unique(rows.filter((r) => r.stale !== true).map((r) => text(r.program)));
  if (output.agent === "patents") {
    return unique(
      rows.map((r) => {
        const number = text(r.patent_number);
        const title = text(r.title);
        return number && title ? `${number}: ${title}` : (number ?? title);
      }),
    );
  }
  return [];
}

/** Kart özetinin çevrilecek satırları (bulgu cümleleri; özel adlar hariç) */
/** Hibe ajanının eski / muhtemelen süresi dolmuş programları (kod işaretler; puana girmez) */
export function staleGrantPrograms(output: AgentOutput): string[] {
  if (output.agent !== "grants") return [];
  return unique((output.table ?? []).filter((r) => r.stale === true).map((r) => text(r.program)));
}

export function translatableSummary(output: AgentOutput): string[] {
  return nameLines(output).length ? [] : summaryLines(output);
}

export type SourceLink = { url: string; title: string; host: string };

/** Karttaki kaynak bağlantıları (sadece http/https) */
export function sourceLinks(output: AgentOutput): SourceLink[] {
  return linksFor(output.sources, MAX_SOURCE_LINKS);
}

/** Verilen id'lerin kaynak bağlantıları (ön rapordaki kriter satırları için) */
export function linksForIds(sources: Source[], ids: string[], max = 3): SourceLink[] {
  const wanted = new Set(ids);
  return linksFor(
    sources.filter((s) => wanted.has(s.id)),
    max,
  );
}

function linksFor(sources: Source[], max: number): SourceLink[] {
  const links: SourceLink[] = [];
  for (const source of sources) {
    let url: URL;
    try {
      url = new URL(source.url);
    } catch {
      continue;
    }
    if (url.protocol !== "https:" && url.protocol !== "http:") continue;
    const host = url.hostname.replace(/^www\./, "");
    links.push({ url: url.href, title: text(source.title) ?? host, host });
    if (links.length === max) break;
  }
  return links;
}
