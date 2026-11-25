import { IdeaDefinitionSchema, type IdeaDefinition } from "@sra/shared";
import type { ScoreBand } from "@sra/agents/score";
import type { DecisionChoice } from "../../../web/src/lib/ideas/decision.ts";
import type { ComparableReport } from "../../../web/src/lib/ideas/versions.ts";
import { isTerminal, type JobSnapshot, type ReportSnapshot, type Runs } from "../../../web/src/lib/jobs/progress.ts";

// Fikir detayının saf modeli (test edilir). Web'deki ideas/[id]/page.tsx ile
// aynı kurallar: son sürümün en yeni tarama ve derin araştırma işi, her sürümün
// son ön raporu ve o rapora verilen karar, karşılaştırma tabanı.

export type JobTrack = { job: JobSnapshot; runs: Runs };

export type VersionView = {
  id: string;
  versionNo: number;
  createdAt: string;
  definition: IdeaDefinition | null;
  score: number | null;
  band: ScoreBand | null;
  decision: { choice: DecisionChoice; note: string | null } | null;
  jobStatus: JobSnapshot["status"] | null;
};

/** Web'deki ComparisonBase ile aynı alanlar */
export type ComparisonBase = ComparableReport & {
  versionNo: number;
  definition: IdeaDefinition | null;
  nextDefinition: IdeaDefinition | null;
  /** Kullanıcının seçtiği pivot ya da yazdığı değişiklik (decisions.note) */
  change: string | null;
  missingAgents: string[];
};

export type IdeaDetail = {
  id: string;
  title: string;
  /** ideas.status: draft | accepted | archived */
  status: string;
  roundsLeft: number;
  versionNo: number | null;
  scan: JobTrack | null;
  /** Son taramanın ön raporu */
  report: ReportSnapshot | null;
  /** Bu rapor için karar verildi mi */
  decided: boolean;
  deep: JobTrack | null;
  fullReportId: string | null;
  /** Derin araştırmanın ajan özetleri için kısa metin çevirileri */
  deepTexts: Record<string, string>;
  versions: VersionView[];
  comparison: ComparisonBase | null;
};

export type VersionInput = {
  id: string;
  version_no: number;
  definition: unknown;
  created_at: string;
  jobs: JobSnapshot[];
};

export type DecisionInput = { report_id: string; choice: string; note: string | null };

export function definitionOf(value: unknown): IdeaDefinition | null {
  const parsed = IdeaDefinitionSchema.safeParse(value);
  return parsed.success ? parsed.data : null;
}

const newestFirst = (jobs: JobSnapshot[]) => [...jobs].sort((a, b) => b.created_at.localeCompare(a.created_at));

/** Son sürüm ve onun en yeni tarama / derin araştırma işi */
export function latestJobs(versions: VersionInput[]) {
  const latest = [...versions].sort((a, b) => b.version_no - a.version_no)[0] ?? null;
  const jobs = newestFirst(latest?.jobs ?? []);
  return {
    latest,
    scanJob: jobs.find((j) => j.type === "scan") ?? null,
    deepJob: jobs.find((j) => j.type === "deep") ?? null,
  };
}

/** Sürüm sekmeleri: her sürümün son ön raporu, kararı ve son tarama durumu */
export function buildVersions(
  versions: VersionInput[],
  reportByVersion: Map<string, ReportSnapshot | null>,
  decisions: DecisionInput[],
): VersionView[] {
  const decisionByReport = new Map(decisions.map((d) => [String(d.report_id), d]));
  return [...versions]
    .sort((a, b) => a.version_no - b.version_no)
    .map((version) => {
      const report = reportByVersion.get(version.id) ?? null;
      const row = report ? decisionByReport.get(report.id) : undefined;
      const lastScan = newestFirst(version.jobs).find((j) => j.type === "scan");
      return {
        id: version.id,
        versionNo: version.version_no,
        createdAt: version.created_at,
        definition: definitionOf(version.definition),
        score: report?.score ?? null,
        band: report?.band ?? null,
        decision: row ? { choice: row.choice as DecisionChoice, note: row.note ?? null } : null,
        jobStatus: lastScan?.status ?? null,
      };
    });
}

/** Karşılaştırma tabanı: son sürümden önceki, raporu olan en yakın sürüm */
export function comparisonBase(
  versions: VersionInput[],
  reportByVersion: Map<string, ReportSnapshot | null>,
  decisions: DecisionInput[],
): ComparisonBase | null {
  const sorted = [...versions].sort((a, b) => a.version_no - b.version_no);
  const last = sorted.at(-1);
  if (!last) return null;
  for (let i = sorted.length - 2; i >= 0; i--) {
    const base = reportByVersion.get(sorted[i].id);
    if (!base) continue;
    return {
      versionNo: sorted[i].version_no,
      score: base.score,
      content: {
        flags: base.content.flags,
        scores: base.content.scores.map(({ criterion, value }) => ({ criterion, value })),
      },
      definition: definitionOf(sorted[i].definition),
      nextDefinition: definitionOf(last.definition),
      change: decisions.find((d) => String(d.report_id) === base.id)?.note ?? null,
      missingAgents: base.content.missing_agents,
    };
  }
  return null;
}

export type DecisionView =
  | { kind: "acceptedReady" }
  | { kind: "accepted" }
  | { kind: "rejected" }
  | { kind: "decided" }
  | { kind: "open"; roundsLeft: number };

/** Karar alanında ne gösterilir (web'deki DecisionArea ile aynı sıra) */
export function decisionView(detail: Pick<IdeaDetail, "status" | "decided" | "roundsLeft" | "fullReportId">): DecisionView {
  if (detail.status === "accepted") return detail.fullReportId ? { kind: "acceptedReady" } : { kind: "accepted" };
  if (detail.status === "archived" || detail.status === "rejected") return { kind: "rejected" };
  if (detail.decided) return { kind: "decided" };
  return { kind: "open", roundsLeft: detail.roundsLeft };
}

/** Canlı izlenecek iş: süren derin araştırma, yoksa süren tarama */
export function activeTrack(detail: Pick<IdeaDetail, "scan" | "deep"> | null | undefined): JobTrack | null {
  if (detail?.deep && !isTerminal(detail.deep.job.status)) return detail.deep;
  if (detail?.scan && !isTerminal(detail.scan.job.status)) return detail.scan;
  return null;
}

/** Tarama rapor üretemediyse aynı sürüm yeniden taranabilir (tur harcamaz) */
export function canRetryScan(detail: Pick<IdeaDetail, "scan" | "report" | "status">): boolean {
  return Boolean(detail.scan && isTerminal(detail.scan.job.status) && !detail.report && detail.status === "draft");
}
