import { IdeaDefinitionSchema } from "@sra/shared";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createRequestClient } from "@/lib/supabase/request";
import { checkDailyQuota, insertJob, SCAN_BUDGET_USD } from "@/lib/ideas/jobs";
import { quotaDeniedBody } from "@/lib/ideas/quota";
import { JobLocaleSchema } from "@/lib/ideas/report-language";
import { MarketRegionBodySchema, withRegionFallback } from "@/lib/market-region";

// POST /api/ideas: onaylanan fikir tanımından kayıtları oluşturur.
//   1. ideas          (kullanıcının oturumuyla, RLS ile)
//   2. idea_versions  (kullanıcının oturumuyla, version_no = 1)
//   3. jobs           (service role ile: type "scan", status "queued")
// Günlük kota (lib/ideas/quota.ts): kullanıcı başına tarama sınırı + global sınır;
// doluysa 429 { error: "dailyLimit", used, limit } ya da { error: "globalLimit" }.
// Hata kodları IdeaFlow.errors.* çeviri anahtarlarıdır.

// locale (isteğe bağlı): işin rapor dili (tr/en/es/ru). Web göndermez; mobil sadece
// arayüzü es/ru ise gönderir. Yoksa profiles.report_language (Ayarlar > Varsayılan rapor dili).
// source (isteğe bağlı): fikir bir başvuru belgesinden geldiyse { kind: "document", file_name }.
// Sadece dosya adı saklanır (ideas.source_file_name); belgenin içeriği hiçbir yerde saklanmaz.
const SourceSchema = z.object({
  kind: z.literal("document"),
  file_name: z.string().trim().min(1).max(255),
});
// market_region (isteğe bağlı): hedef pazar bölgesi (TR | US). Web formu gönderir (varsayılan US);
// mobil göndermez -> TR. Fikre yazılır, sonra değişmez (migration 20261224000001).
const BodySchema = z.object({
  definition: IdeaDefinitionSchema,
  locale: JobLocaleSchema,
  source: SourceSchema.optional(),
  market_region: MarketRegionBodySchema,
});

type ErrorCode = "unauthorized" | "invalidDefinition" | "createFailed";

/**
 * Fikrin belgeden geldiğini işaretler. Kaynak bilgisi asıl akış için şart
 * değil: yazılamazsa (ör. 20261203000002 migration'ı henüz uygulanmadıysa
 * sütun yok, PGRST204) fikir ve tarama yine açılır, sadece uyarı loglanır.
 */
async function markDocumentSource(admin: SupabaseClient, ideaId: string, fileName: string) {
  const { error } = await admin.from("ideas").update({ source: "document", source_file_name: fileName }).eq("id", ideaId);
  if (error) {
    console.warn(
      "[ideas] fikrin kaynağı yazılamadı",
      error.code === "PGRST204" ? "(ideas.source sütunu yok; migration 20261203000002 uygulanmalı)" : error.code,
    );
  }
}

function fail(error: ErrorCode, status: number, extra: Record<string, unknown> = {}) {
  return Response.json({ error, ...extra }, { status });
}

export async function POST(request: Request) {
  // Web: oturum çerezleri; mobil: Authorization: Bearer <token> (RLS ikisinde de geçerli)
  const { supabase, userId } = await createRequestClient(request);
  if (!userId) return fail("unauthorized", 401);

  const body = await request.json().catch(() => null);
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) return fail("invalidDefinition", 400);
  const { definition } = parsed.data;

  const quota = await checkDailyQuota(supabase, userId, "scan", parsed.data.locale);
  if (!quota.ok) return quota.error === "createFailed" ? fail("createFailed", 500) : Response.json(quotaDeniedBody(quota), { status: 429 });

  const region = parsed.data.market_region ?? "TR";
  // Sütun yoksa (migration uygulanmamış) bölgesiz yazılır: fikir TR sayılır
  const { data: idea, error: ideaError } = await withRegionFallback("ideas", (withRegion) =>
    supabase
      .from("ideas")
      .insert({ title: definition.title, ...(withRegion ? { market_region: region } : {}) })
      .select("id")
      .single(),
  );
  if (ideaError || !idea) return fail("createFailed", 500);

  const admin = createAdminClient();
  // Sonraki adımlardan biri başarısız olursa yarım kayıt kalmasın
  // (kullanıcının silme izni yok; silme service role ile, versiyonlar cascade)
  const rollback = () => admin.from("ideas").delete().eq("id", idea.id);

  const { data: version, error: versionError } = await supabase
    .from("idea_versions")
    .insert({ idea_id: idea.id, version_no: 1, definition })
    .select("id")
    .single();
  if (versionError || !version) {
    await rollback();
    return fail("createFailed", 500);
  }

  // Onay zamanı, iş kaydı ve fikrin kaynağı sunucu tarafından yazılır (kullanıcının izni yok)
  const [{ error: approveError }, { error: jobError, denied }] = await Promise.all([
    admin.from("idea_versions").update({ approved_at: new Date().toISOString() }).eq("id", version.id),
    insertJob(admin, { idea_version_id: version.id, type: "scan", budget_usd: SCAN_BUDGET_USD }, quota.reportLanguage, userId),
    parsed.data.source ? markDocumentSource(admin, idea.id, parsed.data.source.file_name) : null,
  ]);
  if (approveError || jobError) {
    await rollback();
    // Ön kontrolden sonra kota dolduysa (aynı anda iki istek) yine anlaşılır mesaj
    return denied ? Response.json(quotaDeniedBody(denied), { status: 429 }) : fail("createFailed", 500);
  }

  return Response.json({ id: idea.id }, { status: 201 });
}
