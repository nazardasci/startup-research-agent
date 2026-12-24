import { readCriteriaSet, type BatchCriteriaSet } from "@sra/agents/batch-criteria";
import type { SupabaseClient } from "@supabase/supabase-js";
import { marketRegionOf, type MarketRegion } from "@sra/shared";
import { isMissingRegionColumn, missingRegionNote } from "../market-region.ts";
import { BATCH_IDEA_COLUMNS, toBatchRow, type BatchIdeaRow, type BatchRow } from "./table.ts";

// Toplu değerlendirme okumaları. HEPSİ kullanıcının oturumlu istemcisiyle
// (RLS) yapılır: kullanıcı kendi gruplarını (evaluation_batches.owner_id) ve kendi
// fikirlerini (ideas.user_id) görür; kurum üyesi ayrıca kurumunun gruplarını ve
// fikirlerini OKUR (org_id, migration 20261224000002). Yazma sadece sahibine: rotalar
// owner_id'yi oturum kullanıcısıyla karşılaştırır (server.ts loadOwnBatch).
// Başka kurumun / kullanıcının grubu "yok" sayılır.
// Service role (admin) burada kullanılmaz; yazmalar rotalarda, sahiplik bu
// okumalarla doğrulandıktan sonra yapılır.
// Saf modül (server-only import etmez): testte sahte istemciyle denenir.

/** owner_id: grubu açan (kurum grubu başkasınınsa listede adı gösterilir, yazma kapalı) */
export type BatchSummary = { id: string; name: string; created_at: string; owner_id?: string };
/**
 * Grubun kriter seti (evaluation_batches.criteria). null: kriter seçimi öncesi
 * açılmış eski grup (6 hazır kriter, eski formül). Açıldıktan sonra değişmez.
 */
export type BatchDetail = BatchSummary & { criteria: BatchCriteriaSet | null; market_region: MarketRegion };

/**
 * Kullanıcının bir grubu, kriter setiyle (RLS). Başkasınınsa ya da yoksa null.
 * Bozuk kriter seti hata fırlatır (sessizce eski formüle düşülmez).
 */
export async function getOwnBatch(supabase: SupabaseClient, batchId: string): Promise<BatchDetail | null> {
  const read = (columns: string) => supabase.from("evaluation_batches").select(columns).eq("id", batchId).maybeSingle();
  let { data, error } = await read("id, name, created_at, owner_id, criteria, market_region");
  if (isMissingRegionColumn(error)) {
    // Bölge sütunu yok (migration 20261224000001 uygulanmamış): grup TR sayılır
    console.warn(missingRegionNote("batches"));
    ({ data, error } = await read("id, name, created_at, owner_id, criteria"));
  }
  if (error) {
    // 42703 / PGRST204: sütun yok
    if (error.code === "42703" || error.code === "PGRST204") console.error("[batches] migration 20261216000001 uygulanmalı");
    throw new Error(`evaluation_batches okunamadı: ${error.message}`);
  }
  if (!data) return null;
  const row = data as unknown as BatchSummary & { criteria: unknown; market_region?: unknown };
  return {
    id: row.id,
    name: row.name,
    created_at: row.created_at,
    ...(row.owner_id ? { owner_id: row.owner_id } : {}),
    criteria: readCriteriaSet(row.criteria),
    market_region: marketRegionOf(row.market_region),
  };
}

/** Kullanıcının grupları ve (kurum üyesiyse) kurumunun grupları, en yeni önce (RLS). */
export async function listOwnBatches(supabase: SupabaseClient, limit = 50): Promise<BatchSummary[]> {
  const { data, error } = await supabase
    .from("evaluation_batches")
    .select("id, name, created_at, owner_id")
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
