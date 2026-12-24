// Toplu değerlendirme: erişim ve sınırlar (saf; test edilir, tarayıcıda da kullanılabilir
// ama env sadece sunucuda okunur).
//
//   SRA_BATCH_USER_IDS  virgülle ayrılmış user id'ler: sadece bu hesaplar toplu
//                       değerlendirmeyi görür ve kullanır. Boşsa özellik herkese kapalı.
//
// Bu hesaplar için toplu işlerde (gruptaki fikirlerin taraması ve detaylı raporu,
// belge özeti) kullanıcı başına günlük sınır uygulanmaz; tüm sistemin günlük iş
// sınırı (SRA_GLOBAL_DAILY_JOB_LIMIT) ise uygulanır. Hesabın normal fikirleri
// normal kotaya tabidir.

import { hasDocumentExtension, MAX_DOCUMENT_BYTES } from "../documents/types.ts";

type Env = Record<string, string | undefined>;

/** Bir grupta en fazla kaç belge */
export const MAX_BATCH_FILES = 10;
/** Kaynaklı ön taramaya aynı anda en fazla kaç fikir */
export const MAX_SCAN_SELECTION = 5;
/** Varsayılan olarak seçili gelen (ön eleme puanına göre ilk N) */
export const DEFAULT_SCAN_SELECTION = 3;
/** Grup adı sınırı (evaluation_batches.name ile aynı) */
export const MAX_BATCH_NAME_CHARS = 120;

export function batchUserIdsFromEnv(env: Env): ReadonlySet<string> {
  return new Set(
    (env.SRA_BATCH_USER_IDS ?? "")
      .split(",")
      .map((id) => id.trim())
      .filter(Boolean),
  );
}

/** Kullanıcı toplu değerlendirmeyi kullanabilir mi. Oturum yoksa hayır. */
export function isBatchUser(userId: string | null | undefined, env: Env): boolean {
  if (!userId) return false;
  return batchUserIdsFromEnv(env).has(userId);
}

export type BatchGate = { ok: true } | { ok: false; status: 401 | 403; error: "unauthorized" | "forbidden" };

/** API rotalarının ilk kontrolü: oturum yoksa 401, listede değilse 403. */
export function batchGate(userId: string | null | undefined, env: Env): BatchGate {
  if (!userId) return { ok: false, status: 401, error: "unauthorized" };
  if (!isBatchUser(userId, env)) return { ok: false, status: 403, error: "forbidden" };
  return { ok: true };
}

/**
 * Yazma (belge ekleme, tarama) sadece grubun sahibine. owner_id okunamadıysa (eski istemci
 * verisi) RLS zaten sadece kendi grubunu döndürüyordu: sahip sayılır.
 */
export function isBatchOwner(batch: { owner_id?: string }, userId: string): boolean {
  return batch.owner_id === undefined || batch.owner_id === userId;
}

/** Gruba bir belge daha eklenebilir mi (sunucu her dosyada kontrol eder). */
export function batchHasRoom(currentCount: number): boolean {
  return currentCount < MAX_BATCH_FILES;
}

/** Tarayıcıda dosya seçilirken: tür ve boyut (asıl kontrol sunucuda: uzantı + imza + boyut). */
export function checkBatchFile(name: string, size: number): "unsupportedType" | "empty" | "tooLarge" | null {
  if (!hasDocumentExtension(name)) return "unsupportedType";
  if (size === 0) return "empty";
  if (size > MAX_DOCUMENT_BYTES) return "tooLarge";
  return null;
}

/** Seçilen dosyalardan kaçı gruba sığar (gruptaki mevcut + bu yüklemede seçilmiş olanlar). */
export function filesThatFit(existingInBatch: number, alreadySelected: number, incoming: number): number {
  return Math.max(0, Math.min(incoming, MAX_BATCH_FILES - existingInBatch - alreadySelected));
}
