import "server-only";
import { describeError, getTaskModel, type AgentModel, type ModelTask } from "@sra/agents";
import { modelEnvForUser } from "@/lib/server/llm";
import { ReportLanguageSchema, type ReportLanguage } from "@sra/shared";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { extractDocumentText, MAX_DOCUMENT_BYTES } from "@/lib/documents/extract";
import { cleanFileName } from "@/lib/documents/types";
import { createRequestClient } from "@/lib/supabase/request";
import { batchGate, batchHasRoom, isBatchUser, MAX_BATCH_FILES } from "./access";
import { isBypassed, quotaConfigFromEnv } from "@/lib/ideas/quota";
import { loadOrgUsage } from "@/lib/orgs/membership";
import { evaluateOrgQuota } from "@/lib/orgs/org-quota";
import { membershipOf } from "@/lib/orgs/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Membership } from "@/lib/orgs/membership";
import { isBatchOwner } from "./access";
import { countBatchIdeas, getOwnBatch, type BatchDetail } from "./queries";
import type { BatchError, BatchErrorBody } from "./types";

// Toplu değerlendirme rotalarının ortak adımları: erişim (SRA_BATCH_USER_IDS),
// grubun sahipliği (RLS), belgenin okunması (bellekte; dosya saklanmaz) ve
// kullanıcı beklerken kısa denemeli model zinciri.

/** Kullanıcı beklerken: zincirdeki tek denemenin süresi (belge özetiyle aynı) */
const ATTEMPT_TIMEOUT_MS = 45_000;
/** Çok parçalı gövdenin dosya dışındaki payı (sınır satırları, locale, özet JSON'u) */
const MULTIPART_OVERHEAD_BYTES = 64 * 1024;

const STATUS: Record<BatchError, number> = {
  unauthorized: 401,
  forbidden: 403,
  invalidInput: 400,
  notFound: 404,
  batchFull: 409,
  empty: 400,
  tooLarge: 413,
  unsupportedType: 415,
  noText: 422,
  noPdfText: 422,
  unreadable: 422,
  notAnIdea: 422,
  summarizeFailed: 502,
  prescreenFailed: 502,
  createFailed: 500,
  connectionLost: 502,
  emptySelection: 400,
  tooMany: 400,
  duplicate: 400,
  alreadyScanned: 409,
  globalLimit: 429,
  scanFailed: 500,
  orgLimit: 429,
  orgDocLimit: 429,
};

export function batchFail(error: BatchError, extra: Omit<BatchErrorBody, "status" | "error"> = {}) {
  return Response.json({ status: "error", error, ...extra } satisfies BatchErrorBody, { status: STATUS[error] });
}

export type BatchAuth = { supabase: SupabaseClient; userId: string; membership: Membership | null };

/**
 * Toplu değerlendirmeyi kullanabilir mi: SRA_BATCH_USER_IDS listesinde ya da bir kurumun
 * üyesi (pilot kurumlar). Kurum üyeliği service role ile okunur.
 */
export async function batchAccess(userId: string | null | undefined): Promise<{ ok: boolean; membership: Membership | null }> {
  if (!userId) return { ok: false, membership: null };
  const membership = await membershipOf(userId);
  return { ok: isBatchUser(userId, process.env) || membership !== null, membership };
}

/** Oturum + izinli hesap ya da kurum üyesi. Değilse 401 / 403 yanıtı. */
export async function authorizeBatchRequest(request: Request): Promise<BatchAuth | Response> {
  const { supabase, userId } = await createRequestClient(request);
  const gate = batchGate(userId, process.env);
  if (!gate.ok && gate.error === "unauthorized") return batchFail(gate.error);
  const access = await batchAccess(userId);
  if (!access.ok) return batchFail("forbidden");
  return { supabase, userId: userId as string, membership: access.membership };
}

/**
 * Grubu (kriter setiyle) kullanıcının oturumuyla (RLS) okur. YAZMA rotaları içindir: grup
 * kullanıcının değilse (kurum grubu olsa bile) 404. Kurum üyesi başkasının grubunu sadece okur.
 */
export async function loadOwnBatch(supabase: SupabaseClient, batchId: string, userId: string): Promise<BatchDetail | Response> {
  if (!z.uuid().safeParse(batchId).success) return batchFail("notFound");
  try {
    const batch = await getOwnBatch(supabase, batchId);
    return batch && isBatchOwner(batch, userId) ? batch : batchFail("notFound");
  } catch (error) {
    console.error("[batches] grup okunamadı:", JSON.stringify(describeError(error)));
    return batchFail("createFailed");
  }
}

/**
 * Kurum üyesi için aylık toplu belge kotası (organizations.monthly_doc_quota). Kurumsuz ve
 * muaf (SRA_QUOTA_BYPASS_USER_IDS) kullanıcıda kontrol yok. Okunamazsa güvenli tarafta: hata.
 */
export async function ensureOrgDocRoom(userId: string, membership: Membership | null): Promise<Response | null> {
  if (!membership || isBypassed(userId, quotaConfigFromEnv(process.env))) return null;
  try {
    const usage = await loadOrgUsage(createAdminClient(), membership.org.id, new Date());
    const decision = evaluateOrgQuota("doc", usage, membership.org);
    return decision.ok ? null : batchFail("orgDocLimit", "limit" in decision ? { max: decision.limit } : {});
  } catch (error) {
    console.error("[batches] kurum belge kotası okunamadı:", JSON.stringify(describeError(error)));
    return batchFail("createFailed");
  }
}

/** Grupta yer var mı (en fazla MAX_BATCH_FILES fikir). */
export async function ensureBatchRoom(supabase: SupabaseClient, batchId: string): Promise<Response | null> {
  try {
    return !batchHasRoom(await countBatchIdeas(supabase, batchId)) ? batchFail("batchFull", { max: MAX_BATCH_FILES }) : null;
  } catch (error) {
    console.error("[batches] fikirler sayılamadı:", JSON.stringify(describeError(error)));
    return batchFail("createFailed");
  }
}

const LocaleSchema = z.string().pipe(ReportLanguageSchema);

export type ReadDocument = { form: FormData; fileName: string; locale: ReportLanguage; text: string; kind: string };

/**
 * multipart/form-data { file, locale, ... } gövdesinden belgeyi okur. Metin
 * SADECE bellekte çıkarılır (lib/documents/extract.ts); dosya hiçbir yere yazılmaz.
 */
export async function readDocumentForm(request: Request): Promise<ReadDocument | Response> {
  const declared = Number(request.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_DOCUMENT_BYTES + MULTIPART_OVERHEAD_BYTES) return batchFail("tooLarge");
  const form = await request.formData().catch(() => null);
  const file = form?.get("file");
  const locale = LocaleSchema.safeParse(form?.get("locale"));
  if (!form || !(file instanceof File) || !locale.success) return batchFail("invalidInput");
  if (file.size > MAX_DOCUMENT_BYTES) return batchFail("tooLarge");
  const fileName = cleanFileName(file.name);
  if (!fileName) return batchFail("invalidInput");
  const extracted = await extractDocumentText(fileName, new Uint8Array(await file.arrayBuffer()));
  if (!extracted.ok) return batchFail(extracted.error);
  return { form, fileName, locale: locale.data, text: extracted.text, kind: extracted.kind };
}

/**
 * Adımın modeli (task: belge özeti ya da ön eleme; Claude seçiliyse FAST, legacy'de
 * ana ajan zinciri), kullanıcı beklerken kısa denemelerle (belge özetiyle aynı ayar).
 * liteFirst: zincir Lite modelle başlar (özet: basit çıkarma; Flash'ın dakikalık
 * kotası aynı anda çalışan ön elemeye kalsın). Yanıtı veren model `used` ile
 * okunur (süre logu için; içerik loglanmaz).
 */
export async function batchModel(
  task: Extract<ModelTask, "document_summary" | "prescreen">,
  label: string,
  /** userId: oturum kullanıcısı (Claude sadece izinli hesaplar için) */
  options: { liteFirst?: boolean; userId: string },
): Promise<{ model: AgentModel; used: () => string | null }> {
  let used: string | null = null;
  const model = getTaskModel(
    task,
    await modelEnvForUser(options.userId, label),
    {
      onFallback: (e, from, to) =>
        console.warn(`[${label}] model yedeğe geçti`, JSON.stringify({ from: from.modelId, to: to.modelId, error: describeError(e).message.slice(0, 160) })),
      onUsage: (usage) => {
        used = usage.modelId;
      },
      onRetry: (e, m, attempt, delayMs) =>
        console.warn(`[${label}] yeniden deneme`, JSON.stringify({ model: m.modelId, attempt, delayMs, error: describeError(e).message.slice(0, 120) })),
    },
    { attemptTimeoutMs: ATTEMPT_TIMEOUT_MS, liteFirst: options.liteFirst },
  );
  return { model, used: () => used };
}

/**
 * Karar rotası (/api/ideas/[id]/decision) için: fikir izinli hesabın bir
 * gruptaki fikriyse kullanıcının günlük sınırı uygulanmaz; global sınır
 * uygulanır ("Detaylı rapor" mevcut accept akışını kullanır). İzinli olmayan
 * hesaplarda yeni sütuna hiç sorgu atılmaz.
 */
export async function batchQuotaOptions(supabase: SupabaseClient, userId: string, ideaId: string): Promise<{ skipUserQuota: boolean }> {
  if (!(await batchAccess(userId)).ok) return { skipUserQuota: false };
  const { data, error } = await supabase.from("ideas").select("batch_id").eq("id", ideaId).maybeSingle();
  return { skipUserQuota: !error && Boolean((data as { batch_id: string | null } | null)?.batch_id) };
}
