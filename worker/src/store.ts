import type { SupabaseClient } from "@supabase/supabase-js";
import type { AgentName, AgentOutput, Source } from "@sra/shared";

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

export type JobContext = { definition: unknown; locale: string };

export interface JobStore {
  /** Sıradaki işi alır ve running yapar (claim_next_job RPC'si). */
  claimNextJob(): Promise<JobRow | null>;
  loadJobContext(job: JobRow): Promise<JobContext>;
  initAgentRuns(jobId: string, agents: readonly AgentName[]): Promise<void>;
  updateAgentRun(jobId: string, agent: AgentName, patch: AgentRunPatch): Promise<void>;
  saveSources(jobId: string, sources: Source[]): Promise<void>;
  updateSpent(jobId: string, spentUsd: number): Promise<void>;
  /** İşi bitirir; hâlâ bekleyen/çalışan ajan satırları failed olur. */
  finishJob(jobId: string, finish: JobFinish): Promise<void>;
  /** startedBefore'dan önce başlayıp hâlâ running olan işleri failed yapar; id'lerini döndürür. */
  failStaleJobs(startedBefore: Date, error: string): Promise<string[]>;
}

/**
 * İşin rapor dili: önce işe kaydedilen dil (fikrin girildiği arayüz dili),
 * yoksa kullanıcının profilindeki varsayılan, o da yoksa Türkçe.
 */
export function pickReportLanguage(jobLanguage: string | null | undefined, profileLanguage: string | null | undefined) {
  for (const lang of [jobLanguage, profileLanguage]) if (lang === "tr" || lang === "en") return lang;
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
      const { data, error } = await db.rpc("claim_next_job");
      check(error, "claim_next_job");
      const rows = (data ?? []) as JobRow[];
      return rows[0] ?? null;
    },

    async loadJobContext(job) {
      const { data: version, error } = await db
        .from("idea_versions")
        .select("definition, ideas(user_id)")
        .eq("id", job.idea_version_id)
        .single();
      check(error, "idea_versions okunamadı");
      if (!version) throw new Error("idea_versions bulunamadı");
      const idea = version.ideas as unknown as { user_id: string } | null;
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
      return { definition: version.definition, locale: pickReportLanguage(job.report_language, profileLanguage) };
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
