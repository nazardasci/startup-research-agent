import { IdeaDefinitionSchema } from "@sra/shared";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createRequestClient } from "@/lib/supabase/request";
import { checkDailyQuota, insertJob, SCAN_BUDGET_USD } from "@/lib/ideas/jobs";
import { quotaDeniedBody } from "@/lib/ideas/quota";
import { JobLocaleSchema } from "@/lib/ideas/report-language";

// POST /api/ideas: onaylanan fikir tanımından kayıtları oluşturur.
//   1. ideas          (kullanıcının oturumuyla, RLS ile)
//   2. idea_versions  (kullanıcının oturumuyla, version_no = 1)
//   3. jobs           (service role ile: type "scan", status "queued")
// Günlük kota (lib/ideas/quota.ts): kullanıcı başına tarama sınırı + global sınır;
// doluysa 429 { error: "dailyLimit", used, limit } ya da { error: "globalLimit" }.
// Hata kodları IdeaFlow.errors.* çeviri anahtarlarıdır.

// locale (isteğe bağlı): işin rapor dili (tr/en/es/ru). Web göndermez; mobil sadece
// arayüzü es/ru ise gönderir. Yoksa profiles.report_language (Ayarlar > Varsayılan rapor dili).
const BodySchema = z.object({ definition: IdeaDefinitionSchema, locale: JobLocaleSchema });

type ErrorCode = "unauthorized" | "invalidDefinition" | "createFailed";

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

  const { data: idea, error: ideaError } = await supabase
    .from("ideas")
    .insert({ title: definition.title })
    .select("id")
    .single();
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

  // Onay zamanı ve iş kaydı sunucu tarafından yazılır (kullanıcının izni yok)
  const [{ error: approveError }, { error: jobError, denied }] = await Promise.all([
    admin.from("idea_versions").update({ approved_at: new Date().toISOString() }).eq("id", version.id),
    insertJob(admin, { idea_version_id: version.id, type: "scan", budget_usd: SCAN_BUDGET_USD }, quota.reportLanguage, userId),
  ]);
  if (approveError || jobError) {
    await rollback();
    // Ön kontrolden sonra kota dolduysa (aynı anda iki istek) yine anlaşılır mesaj
    return denied ? Response.json(quotaDeniedBody(denied), { status: 429 }) : fail("createFailed", 500);
  }

  return Response.json({ id: idea.id }, { status: 201 });
}
