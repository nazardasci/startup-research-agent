import { IdeaDefinitionSchema } from "@sra/shared";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createRequestClient } from "@/lib/supabase/request";
import { checkDailyQuota, insertJob, SCAN_BUDGET_USD } from "@/lib/ideas/jobs";

// POST /api/ideas: onaylanan fikir tanımından kayıtları oluşturur.
//   1. ideas          (kullanıcının oturumuyla, RLS ile)
//   2. idea_versions  (kullanıcının oturumuyla, version_no = 1)
//   3. jobs           (service role ile: type "scan", status "queued")
// Günlük limit: bugün (Europe/Istanbul) açılan iş sayısı < profiles.daily_report_limit.
// Hata kodları IdeaFlow.errors.* çeviri anahtarlarıdır.

// locale (isteğe bağlı): işin rapor dili. Web ve mobil göndermez; o zaman
// profiles.report_language (Ayarlar > Tercihler > Varsayılan rapor dili) kullanılır.
const BodySchema = z.object({ definition: IdeaDefinitionSchema, locale: z.enum(["tr", "en"]).optional() });

type ErrorCode = "unauthorized" | "invalidDefinition" | "dailyLimit" | "createFailed";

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

  const quota = await checkDailyQuota(supabase, userId, parsed.data.locale);
  if (!quota.ok) return quota.error === "dailyLimit" ? fail("dailyLimit", 429, { limit: quota.limit }) : fail("createFailed", 500);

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
  const [{ error: approveError }, { error: jobError }] = await Promise.all([
    admin.from("idea_versions").update({ approved_at: new Date().toISOString() }).eq("id", version.id),
    insertJob(admin, { idea_version_id: version.id, type: "scan", budget_usd: SCAN_BUDGET_USD }, quota.reportLanguage),
  ]);
  if (approveError || jobError) {
    await rollback();
    return fail("createFailed", 500);
  }

  return Response.json({ id: idea.id }, { status: 201 });
}
