import type { SupabaseClient } from "@supabase/supabase-js";
import { isReportLanguage, marketRegionOf, type MarketRegion, type ReportLanguage } from "@sra/shared";
import { log } from "./log.ts";
import { SCORING_VERSION, type ScoreResult } from "@sra/agents";
import {
  AgentOutputSchema,
  PreliminaryReportSchema,
  type AgentName,
  type AgentOutput,
  type FullReport,
  type PreliminaryReport,
  type Source,
} from "@sra/shared";

// Veritabanı işlemleri. Worker secret key (service role) kullanır, RLS'i atlar;
// bu yüzden sadece worker'ın işleri burada: iş almak ve sonuç yazmak.

export type JobRow = {
  id: string;
  idea_version_id: string;
  type: "scan" | "deep";
  status: string;
  budget_usd: number | string;
  spent_usd: number | string;
  started_at: string | null;
  /** Fikrin girildiği arayüz dili (migration 20261115000001). Eski işlerde null. */
  report_language?: string | null;
};

export type RunStatus = "waiting" | "running" | "done" | "partial" | "failed";
export type FinalJobStatus = "done" | "partial" | "failed";

export type AgentRunPatch = {
  status: RunStatus;
  output?: AgentOutput | null;
  cost_usd?: number;
  duration_s?: number;
};

export type JobFinish = { status: FinalJobStatus; error: string | null; spent_usd: number };

/** region: fikrin hedef pazar bölgesi (ideas.market_region; sütun yoksa ya da eski kayıtta TR) */
export type JobContext = { definition: unknown; locale: string; region?: MarketRegion };

/** Hedef pazar bölgesi migration'ı (ideas.market_region, evaluation_batches.market_region) */
export const MARKET_REGION_MIGRATION = "20261224000001";
export const ORGS_MIGRATION = "20261224000002";

/** Tablo / ilişki yok (kurum migration'ı uygulanmamış) */
export const isMissingTable = (error: { code?: string | null } | null | undefined) =>
  ["42P01", "PGRST200", "PGRST205", "42703"].includes(error?.code ?? "");

/** PostgREST / Postgres "sütun yok" hatası */
export const isMissingColumn = (error: { code?: string } | null | undefined) =>
  error?.code === "42703" || error?.code === "PGRST204";

/** Ön rapor kaydı (reports, kind "preliminary"). Puanı kod hesaplar (score.ts). */
export type PreliminaryReportRow = {
  job_id: string;
  idea_version_id: string;
  score: ScoreResult;
  content: PreliminaryReport;
  /** Raporu yazan modeller (iç kayıt; arayüzde gösterilmez) */
  models?: string[];
};

/** Detaylı rapor kaydı (reports, kind "full"). Puanı kod hesaplar (score.ts). */
export type FullReportRow = {
  job_id: string;
  idea_version_id: string;
  score: ScoreResult;
  content: FullReport;
  /** Raporu yazan modeller (iç kayıt; arayüzde gösterilmez) */
  models?: string[];
};

/** Derin araştırmanın girdisi: aynı versiyonun son tarama işinin ajan çıktıları ve ön raporu */
export type ScanContext = { scanJobId: string | null; outputs: AgentOutput[]; preliminary: PreliminaryReport | null };

/** Worker'ın çalıştırdığı iş türleri */
export const SUPPORTED_JOB_TYPES = ["scan", "deep"] as const;

/**
 * reports.score_breakdown: puanlama sürümü, ağırlıklar, puan dökümü + raporu yazan modeller (generated_by).
 * Web bu alanı okumaz; model adı kullanıcıya gösterilmez.
 */
export function scoreBreakdown(row: { score: ScoreResult; models?: string[] }) {
  return {
    // Puanlama sürümü ve kullanılan ağırlıklar (docs/scoring.md); eski kayıtlarda yok (sürüm 1)
    scoring_version: SCORING_VERSION,
    weights: row.score.weights,
    score: row.score.score,
    band: row.score.band,
    items: row.score.items,
    generated_by: { models: row.models ?? [] },
  };
}

export interface JobStore {
  /** Sıradaki işi alır ve running yapar (claim_next_job RPC'si). */
  claimNextJob(): Promise<JobRow | null>;
  loadJobContext(job: JobRow): Promise<JobContext>;
  /** İşin sahibi (ideas.user_id): Claude izin listesi için. Yoksa sahip bilinmez (legacy). */
  loadJobOwner?(job: JobRow): Promise<string | null>;
  /**
   * Kullanıcının kurumu Claude'a izinli mi (organizations.claude_enabled). Kurumsuzsa ya da
   * tablolar yoksa (migration 20261224000002 uygulanmamış) false.
   */
  loadOwnerOrgClaude?(userId: string): Promise<boolean>;
  initAgentRuns(jobId: string, agents: readonly AgentName[]): Promise<void>;
  updateAgentRun(jobId: string, agent: AgentName, patch: AgentRunPatch): Promise<void>;
  saveSources(jobId: string, sources: Source[]): Promise<void>;
  updateSpent(jobId: string, spentUsd: number): Promise<void>;
  /** İşin ön raporunu yazar (varsa öncekinin yerine). */
  saveReport(row: PreliminaryReportRow): Promise<void>;
  /** Derin araştırma için aynı versiyonun son bitmiş tarama işinin çıktıları ve ön raporu */
  loadScanContext(ideaVersionId: string): Promise<ScanContext>;
  /** İşin detaylı raporunu yazar (varsa öncekinin yerine). */
  saveFullReport(row: FullReportRow): Promise<void>;
  /** İşi bitirir; hâlâ bekleyen/çalışan ajan satırları failed olur. */
  finishJob(jobId: string, finish: JobFinish): Promise<void>;
  /** startedBefore'dan önce başlayıp hâlâ running olan işleri failed yapar; id'lerini döndürür. */
  failStaleJobs(startedBefore: Date, error: string): Promise<string[]>;
}

/**
 * İşin rapor dili: önce işe kaydedilen dil (fikrin girildiği arayüz dili),
 * yoksa kullanıcının profilindeki varsayılan, o da yoksa Türkçe.
 */
/** İşin dili (tr/en/es/ru), yoksa profilinki (tr/en), o da yoksa tr */
export function pickReportLanguage(jobLanguage: string | null | undefined, profileLanguage: string | null | undefined): ReportLanguage {
  for (const lang of [jobLanguage, profileLanguage]) if (isReportLanguage(lang)) return lang;
  return "tr";
}

/** numeric(10,4) sütunları için */
export const round4 = (usd: number) => Math.round(usd * 10_000) / 10_000;

function check(error: { message: string; code?: string } | null, what: string) {
  if (error) throw new Error(`${what}: ${error.message}${error.code ? ` (${error.code})` : ""}`);
}

export function createSupabaseStore(db: SupabaseClient): JobStore {
  const failOpenRuns = async (jobIds: string[]) => {
    if (!jobIds.length) return;
    const { error } = await db
      .from("agent_runs")
      .update({ status: "failed" })
      .in("job_id", jobIds)
      .in("status", ["waiting", "running"]);
    check(error, "agent_runs kapatılamadı");
  };

  return {
    async claimNextJob() {
      const { data, error } = await db.rpc("claim_next_job", { job_types: [...SUPPORTED_JOB_TYPES] });
      if (error?.code === "PGRST202") {
        throw new Error("claim_next_job(job_types) bulunamadı: migration 20261115000002 uygulanmalı");
      }
      check(error, "claim_next_job");
      const rows = (data ?? []) as JobRow[];
      return rows[0] ?? null;
    },

    async loadJobOwner(job) {
      const { data, error } = await db.from("idea_versions").select("ideas(user_id)").eq("id", job.idea_version_id).maybeSingle();
      check(error, "iş sahibi okunamadı");
      const idea = data?.ideas as unknown as { user_id: string } | null;
      return idea?.user_id ?? null;
    },

    async loadOwnerOrgClaude(userId) {
      const { data, error } = await db
        .from("organization_members")
        .select("organizations ( claude_enabled )")
        .eq("user_id", userId)
        .maybeSingle();
      if (error) {
        if (isMissingTable(error)) {
          log.warn(`kurum tabloları yok; kurumsuz sayıldı (migration ${ORGS_MIGRATION} uygulanmalı)`);
          return false;
        }
        check(error, "kurum okunamadı");
      }
      const org = (data as { organizations?: { claude_enabled?: boolean } | { claude_enabled?: boolean }[] | null } | null)?.organizations;
      const row = Array.isArray(org) ? org[0] : org;
      return row?.claude_enabled === true;
    },

    async loadJobContext(job) {
      const read = (columns: string) =>
        db.from("idea_versions").select(columns).eq("id", job.idea_version_id).single();
      let { data: version, error } = await read("definition, ideas(user_id, market_region)");
      if (isMissingColumn(error)) {
        // Migration uygulanmadan önce: bölge sütunu yok, TR varsayılır
        log.warn(`ideas.market_region sütunu yok; TR varsayıldı (migration ${MARKET_REGION_MIGRATION} uygulanmalı)`, { job: job.id });
        ({ data: version, error } = await read("definition, ideas(user_id)"));
      }
      check(error, "idea_versions okunamadı");
      if (!version) throw new Error("idea_versions bulunamadı");
      const row = version as unknown as { definition: unknown; ideas: { user_id: string; market_region?: string | null } | null };
      const idea = row.ideas;
      // İşte dil kayıtlıysa profili okumaya gerek yok
      let profileLanguage: string | null = null;
      if (!job.report_language && idea?.user_id) {
        const { data: profile, error: profileError } = await db
          .from("profiles")
          .select("report_language")
          .eq("id", idea.user_id)
          .maybeSingle();
        check(profileError, "profiles okunamadı");
        profileLanguage = profile?.report_language ?? null;
      }
      return {
        definition: row.definition,
        locale: pickReportLanguage(job.report_language, profileLanguage),
        region: marketRegionOf(idea?.market_region),
      };
    },

    async initAgentRuns(jobId, agents) {
      const { error } = await db.from("agent_runs").upsert(
        agents.map((agent) => ({ job_id: jobId, agent, status: "waiting" })),
        { onConflict: "job_id,agent" },
      );
      check(error, "agent_runs oluşturulamadı");
    },

    async updateAgentRun(jobId, agent, patch) {
      const { error } = await db.from("agent_runs").update(patch).eq("job_id", jobId).eq("agent", agent);
      check(error, `agent_runs güncellenemedi (${agent})`);
    },

    async saveSources(jobId, sources) {
      if (!sources.length) return;
      const { error } = await db.from("sources").upsert(
        sources.map((s) => ({
          job_id: jobId,
          source_key: s.id,
          url: s.url,
          title: s.title,
          accessed_at: s.accessed_at,
          snippet: s.snippet,
        })),
        { onConflict: "job_id,source_key", ignoreDuplicates: true },
      );
      check(error, "sources yazılamadı");
    },

    async updateSpent(jobId, spentUsd) {
      const { error } = await db.from("jobs").update({ spent_usd: round4(spentUsd) }).eq("id", jobId);
      check(error, "jobs.spent_usd güncellenemedi");
    },

    async saveReport(row) {
      // Aynı işin eski ön raporu varsa silinir (tek rapor: reports_job_id_kind_key)
      const { error: deleteError } = await db
        .from("reports")
        .delete()
        .eq("job_id", row.job_id)
        .eq("kind", "preliminary");
      check(deleteError, "eski ön rapor silinemedi");
      const { error } = await db.from("reports").insert({
        idea_version_id: row.idea_version_id,
        job_id: row.job_id,
        kind: "preliminary",
        score: row.score.score,
        score_breakdown: scoreBreakdown(row),
        content: row.content,
      });
      check(error, "ön rapor yazılamadı");
    },

    async loadScanContext(ideaVersionId) {
      const { data: scan, error } = await db
        .from("jobs")
        .select("id")
        .eq("idea_version_id", ideaVersionId)
        .eq("type", "scan")
        .in("status", ["done", "partial"])
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();
      check(error, "tarama işi okunamadı");
      if (!scan) return { scanJobId: null, outputs: [], preliminary: null };
      const [{ outputs }, { data: report, error: reportError }] = await Promise.all([
        loadAgentOutputs(db, scan.id as string),
        db.from("reports").select("content").eq("job_id", scan.id).eq("kind", "preliminary").maybeSingle(),
      ]);
      check(reportError, "ön rapor okunamadı");
      const parsed = report ? PreliminaryReportSchema.safeParse(report.content) : null;
      return { scanJobId: scan.id as string, outputs, preliminary: parsed?.success ? parsed.data : null };
    },

    async saveFullReport(row) {
      const { error: deleteError } = await db.from("reports").delete().eq("job_id", row.job_id).eq("kind", "full");
      check(deleteError, "eski detaylı rapor silinemedi");
      const { error } = await db.from("reports").insert({
        idea_version_id: row.idea_version_id,
        job_id: row.job_id,
        kind: "full",
        score: row.score.score,
        score_breakdown: scoreBreakdown(row),
        content: row.content,
      });
      check(error, "detaylı rapor yazılamadı");
    },

    async finishJob(jobId, finish) {
      const { error } = await db
        .from("jobs")
        .update({
          status: finish.status,
          error: finish.error,
          spent_usd: round4(finish.spent_usd),
          finished_at: new Date().toISOString(),
        })
        .eq("id", jobId)
        .eq("status", "running"); // bu arada zaman aşımıyla kapatıldıysa dokunma
      check(error, "iş kapatılamadı");
      await failOpenRuns([jobId]);
    },

    async failStaleJobs(startedBefore, message) {
      const { data, error } = await db
        .from("jobs")
        .update({ status: "failed", error: message, finished_at: new Date().toISOString() })
        .eq("status", "running")
        .lt("started_at", startedBefore.toISOString())
        .select("id");
      check(error, "takılı işler kapatılamadı");
      const ids = (data ?? []).map((row) => row.id as string);
      await failOpenRuns(ids);
      return ids;
    },
  };
}

/** Bir işin kayıtlı ajan çıktıları (ön raporu sonradan üretmek için, scripts/preliminary.ts). */
export async function loadAgentOutputs(db: SupabaseClient, jobId: string) {
  const { data, error } = await db.from("agent_runs").select("agent, status, output").eq("job_id", jobId);
  check(error, "agent_runs okunamadı");
  const outputs: AgentOutput[] = [];
  const missing: AgentName[] = [];
  for (const row of data ?? []) {
    const parsed = row.output ? AgentOutputSchema.safeParse(row.output) : null;
    if (parsed?.success && row.status !== "failed") outputs.push(parsed.data);
    else missing.push(row.agent as AgentName);
  }
  return { outputs, missing };
}
