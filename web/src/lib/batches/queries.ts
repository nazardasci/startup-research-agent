import type { SupabaseClient } from "@supabase/supabase-js";
import { BATCH_IDEA_COLUMNS, toBatchRow, type BatchIdeaRow, type BatchRow } from "./table.ts";

// Toplu değerlendirme okumaları. HEPSİ kullanıcının oturumlu istemcisiyle
// (RLS) yapılır: kullanıcı sadece kendi gruplarını (evaluation_batches.owner_id)
// ve kendi fikirlerini (ideas.user_id) görür. Başkasının grubu "yok" sayılır.
// Service role (admin) burada kullanılmaz; yazmalar rotalarda, sahiplik bu
// okumalarla doğrulandıktan sonra yapılır.
// Saf modül (server-only import etmez): testte sahte istemciyle denenir.

export type BatchSummary = { id: string; name: string; created_at: string };

/** Kullanıcının bir grubu (RLS). Başkasınınsa ya da yoksa null. */
export async function getOwnBatch(supabase: SupabaseClient, batchId: string): Promise<BatchSummary | null> {
  const { data, error } = await supabase
    .from("evaluation_batches")
    .select("id, name, created_at")
    .eq("id", batchId)
    .maybeSingle();
  if (error) throw new Error(`evaluation_batches okunamadı: ${error.message}`);
  return (data as BatchSummary | null) ?? null;
}

/** Kullanıcının grupları, en yeni önce (RLS). */
export async function listOwnBatches(supabase: SupabaseClient, limit = 50): Promise<BatchSummary[]> {
  const { data, error } = await supabase
    .from("evaluation_batches")
    .select("id, name, created_at")
    .order("created_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`evaluation_batches okunamadı: ${error.message}`);
  return (data as BatchSummary[] | null) ?? [];
}

/** Gruptaki fikir sayısı (RLS): 10 belge sınırı sunucuda da uygulanır. */
export async function countBatchIdeas(supabase: SupabaseClient, batchId: string): Promise<number> {
  const { count, error } = await supabase
    .from("ideas")
    .select("id", { count: "exact", head: true })
    .eq("batch_id", batchId);
  if (error) throw new Error(`ideas sayılamadı: ${error.message}`);
  return count ?? 0;
}

/** Gruptaki fikirler tablo satırı olarak (RLS). */
export async function getBatchRows(supabase: SupabaseClient, batchId: string): Promise<BatchRow[]> {
  const { data, error } = await supabase.from("ideas").select(BATCH_IDEA_COLUMNS).eq("batch_id", batchId);
  if (error) throw new Error(`ideas okunamadı: ${error.message}`);
  return ((data as unknown as BatchIdeaRow[] | null) ?? []).map(toBatchRow);
}

export type ScanCandidate = { ideaId: string; versionId: string; status: string; hasScan: boolean };

/**
 * Taramaya seçilen fikirler (RLS + batch_id). Sadece bu gruptaki ve
 * kullanıcının kendi fikirleri döner; listede olmayan id'yi rota reddeder.
 */
export async function getScanCandidates(
  supabase: SupabaseClient,
  batchId: string,
  ideaIds: readonly string[],
): Promise<ScanCandidate[]> {
  const { data, error } = await supabase
    .from("ideas")
    .select("id, status, idea_versions ( id, version_no, jobs ( id, type ) )")
    .eq("batch_id", batchId)
    .in("id", [...ideaIds]);
  if (error) throw new Error(`ideas okunamadı: ${error.message}`);
  type Row = { id: string; status: string; idea_versions: { id: string; version_no: number; jobs: { type: string }[] | null }[] | null };
  return ((data as unknown as Row[] | null) ?? []).flatMap((row) => {
    const latest = [...(row.idea_versions ?? [])].sort((a, b) => b.version_no - a.version_no)[0];
    if (!latest) return [];
    return [
      {
        ideaId: row.id,
        versionId: latest.id,
        status: row.status,
        hasScan: (latest.jobs ?? []).some((job) => job.type === "scan"),
      },
    ];
  });
}
