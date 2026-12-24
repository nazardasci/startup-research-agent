import type { SupabaseClient } from "@supabase/supabase-js";
import type { MarketRegion } from "@sra/shared";
import { isMissingRegionColumn, missingRegionNote } from "../market-region.ts";

// Toplu yüklemede bir belgenin kayıtları: ideas (batch_id, ön eleme, kaynak dahil
// TEK insert) + idea_versions (versiyon 1). Model çağrılarından SONRA çalışır.
//
// - Yazma service role ile yapılır, user_id açıkça verilir. Erişim ve grubun
//   sahipliği istek başında kullanıcının oturumuyla (RLS) doğrulanmıştır. Kullanıcı
//   istemcisi kullanılmaz: akış uzun sürer (model çağrıları 10-80 sn) ve isteğin
//   başındaki erişim token'ı bu sırada dolabilir (JWT expired); akış içinde
//   yenilenemez.
// - Geçici hatada (ağ, zaman aşımı, 5xx, bağlantı havuzu, kilitlenme) BİR KEZ
//   yeniden denenir. Fikrin id'si baştan üretilir: ilk insert aslında yazılmış ama
//   yanıt kaybolmuşsa yeniden deneme 23505 (aynı anahtar) alır ve kayıt var sayılır.
//   Böylece grupta çift kayıt oluşmaz.
// - Versiyon yazılamazsa fikir silinir (yarım kayıt kalmasın; versiyonlar cascade).
// - Her hata adım, deneme, HTTP durumu, Postgres/PostgREST kodu, mesaj, ayrıntı ve
//   ipucuyla loglanır. Fikir metni loglanmaz ("Failing row contains" kırpılır).

export type RecordStep = "idea" | "version" | "rollback";

export type DbFailure = {
  step: RecordStep;
  attempt: number;
  status: number | null;
  code: string | null;
  message: string;
  details: string | null;
  hint: string | null;
  transient: boolean;
};

type DbResult = { error: { code?: string; message?: string; details?: string; hint?: string } | null; status?: number };

/** Yeniden denemeden önce bekleme */
export const RECORD_RETRY_DELAY_MS = 1_000;

// Postgres: serileştirme / kilitlenme, sorgu zaman aşımı, yönetici kapattı, çok bağlantı, bağlantı sınıfı 08
const TRANSIENT_PG = /^(40001|40P01|57014|57P01|57P03|53300|08\d{3})$/;
// PostgREST: veritabanına bağlanamadı / havuz zaman aşımı
const TRANSIENT_PGRST = /^PGRST00[0-3]$/;
const TRANSIENT_MESSAGE = /fetch failed|network|socket|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|timed? ?out|aborted/i;

export function isTransientDbError(status: number | null, code: string | null, message: string): boolean {
  if (code && (TRANSIENT_PG.test(code) || TRANSIENT_PGRST.test(code))) return true;
  if (status !== null && (status === 408 || status === 429 || status >= 500)) return true;
  // supabase-js ağ hatasında status 0 ve kodsuz döner
  return (status === null || status === 0) && TRANSIENT_MESSAGE.test(message);
}

/** Satır içeriği loglanmasın: "Failing row contains (...)" kırpılır; uzun metin kısaltılır */
export function safeDetails(details: string | null | undefined): string | null {
  if (!details) return null;
  if (/^Failing row contains/i.test(details)) return "Failing row contains (…)";
  return details.length > 300 ? `${details.slice(0, 300)}…` : details;
}

export function toFailure(step: RecordStep, attempt: number, result: DbResult | { thrown: unknown }): DbFailure {
  if ("thrown" in result) {
    const message = result.thrown instanceof Error ? `${result.thrown.name}: ${result.thrown.message}` : String(result.thrown);
    return { step, attempt, status: null, code: null, message, details: null, hint: null, transient: isTransientDbError(null, null, message) };
  }
  const status = typeof result.status === "number" ? result.status : null;
  const code = result.error?.code || null;
  const message = result.error?.message ?? "unknown";
  return {
    step,
    attempt,
    status,
    code,
    message,
    details: safeDetails(result.error?.details),
    hint: result.error?.hint || null,
    transient: isTransientDbError(status, code, message),
  };
}

export type BatchIdeaRecord = {
  userId: string;
  batchId: string;
  title: string;
  prescreen: unknown;
  fileName: string;
  definition: unknown;
  /** Grubun hedef pazar bölgesi (yoksa yazılmaz: veritabanı varsayılanı TR) */
  marketRegion?: MarketRegion;
};

export type RecordDeps = {
  newId?: () => string;
  sleep?: (ms: number) => Promise<void>;
  log?: (label: string, data: Record<string, unknown>) => void;
};

export type RecordResult = { ok: true; ideaId: string; attempts: number } | { ok: false; failure: DbFailure };

const defaultLog = (label: string, data: Record<string, unknown>) => console.error(label, JSON.stringify(data));

async function run(step: RecordStep, attempt: number, query: () => PromiseLike<DbResult>): Promise<DbFailure | null> {
  try {
    const result = await query();
    return result.error ? toFailure(step, attempt, result) : null;
  } catch (thrown) {
    return toFailure(step, attempt, { thrown });
  }
}

export async function createBatchIdeaRecord(admin: SupabaseClient, record: BatchIdeaRecord, deps: RecordDeps = {}): Promise<RecordResult> {
  const ideaId = (deps.newId ?? (() => crypto.randomUUID()))();
  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const log = deps.log ?? defaultLog;
  const context = { batchId: record.batchId, ideaId };
  let ideaWritten = false;
  // Bölge sütunu yoksa (migration uygulanmamış) bölgesiz yazılır: fikir TR sayılır
  let withRegion = record.marketRegion !== undefined;
  let versionWritten = false;
  let last: DbFailure | null = null;

  for (let attempt = 1; attempt <= 2; attempt++) {
    if (!ideaWritten) {
      const insertIdea = () =>
        admin.from("ideas").insert({
          id: ideaId,
          user_id: record.userId,
          title: record.title,
          batch_id: record.batchId,
          prescreen: record.prescreen,
          source: "document",
          source_file_name: record.fileName,
          ...(withRegion ? { market_region: record.marketRegion } : {}),
        });
      let failure = await run("idea", attempt, insertIdea);
      if (failure && withRegion && isMissingRegionColumn(failure)) {
        log(missingRegionNote("batches"), context);
        withRegion = false;
        failure = await run("idea", attempt, insertIdea);
      }
      // Yeniden denemede 23505: ilk deneme aslında yazmış (yanıt kaybolmuştu)
      if (!failure || (attempt > 1 && failure.code === "23505")) ideaWritten = true;
      else last = failure;
    }
    if (ideaWritten && !versionWritten) {
      const failure = await run("version", attempt, () =>
        admin.from("idea_versions").insert({ idea_id: ideaId, version_no: 1, definition: record.definition }),
      );
      if (!failure || (attempt > 1 && failure.code === "23505")) versionWritten = true;
      else last = failure;
    }
    if (ideaWritten && versionWritten) return { ok: true, ideaId, attempts: attempt };

    const failure = last as DbFailure;
    const retry = attempt === 1 && failure.transient;
    log(retry ? "[batch-documents] kayıt hatası, yeniden deneniyor" : "[batch-documents] kayıt oluşturulamadı", {
      ...context,
      ...failure,
    });
    if (!retry) break;
    await sleep(RECORD_RETRY_DELAY_MS);
  }

  // Fikir yazıldıysa ya da yazılıp yazılmadığı bilinmiyorsa (yanıtı kaybolan insert) sil.
  // id bu istekte üretildi; başka bir kayda dokunmaz, kayıt yoksa işlem boştur.
  if (ideaWritten || last?.transient) {
    const rollback = await run("rollback", 1, () => admin.from("ideas").delete().eq("id", ideaId));
    if (rollback) log("[batch-documents] yarım kayıt silinemedi", { ...context, ...rollback });
  }
  return { ok: false, failure: last as DbFailure };
}
