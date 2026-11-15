import { IdeaDefinitionSchema } from "@sra/shared";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { startOfDayIso } from "@/lib/ideas/day";

// POST /api/ideas: onaylanan fikir tanımından kayıtları oluşturur.
//   1. ideas          (kullanıcının oturumuyla, RLS ile)
//   2. idea_versions  (kullanıcının oturumuyla, version_no = 1)
//   3. jobs           (service role ile: type "scan", status "queued")
// Günlük limit: bugün (Europe/Istanbul) açılan iş sayısı < profiles.daily_report_limit.
// Hata kodları IdeaFlow.errors.* çeviri anahtarlarıdır.

// Her işin maliyet üst sınırı (CLAUDE.md kural 4). Servisler ücretsiz katmanda;
// worker harcamayı liste fiyatlarıyla tahmin eder (packages/agents/src/cost.ts).
// Hızlı tarama ≈ 0.07 USD (8 Tavily araması + Groq); Groq sınırına takılıp
// Gemini'ye düşen her ajan ≈ +0.015 USD. 0.25 bu durumlara pay bırakır.
const SCAN_BUDGET_USD = 0.25;

// locale: fikrin girildiği arayüz dili. İşin rapor dili olur; gönderilmezse
// profiles.report_language (varsayılan) kullanılır.
const BodySchema = z.object({ definition: IdeaDefinitionSchema, locale: z.enum(["tr", "en"]).optional() });

type ErrorCode = "unauthorized" | "invalidDefinition" | "dailyLimit" | "createFailed";

function fail(error: ErrorCode, status: number, extra: Record<string, unknown> = {}) {
  return Response.json({ error, ...extra }, { status });
}

export async function POST(request: Request) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getClaims();
  const userId = auth?.claims?.sub;
  if (!userId) return fail("unauthorized", 401);

  const body = await request.json().catch(() => null);
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) return fail("invalidDefinition", 400);
  const { definition } = parsed.data;

  // Günlük limit (RLS sayesinde sadece kullanıcının kendi işleri sayılır)
  const [{ data: profile, error: profileError }, { count, error: countError }] = await Promise.all([
    supabase.from("profiles").select("daily_report_limit, report_language").eq("id", userId).single(),
    supabase
      .from("jobs")
      .select("id", { count: "exact", head: true })
      .gte("created_at", startOfDayIso(new Date())),
  ]);
  if (profileError || countError || count === null) return fail("createFailed", 500);
  const limit = profile.daily_report_limit;
  if (count >= limit) return fail("dailyLimit", 429, { limit });
  const reportLanguage = parsed.data.locale ?? (profile.report_language === "en" ? "en" : "tr");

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
  const job = { idea_version_id: version.id, type: "scan", status: "queued", budget_usd: SCAN_BUDGET_USD };
  const insertJob = async () => {
    const result = await admin.from("jobs").insert({ ...job, report_language: reportLanguage });
    // jobs.report_language migration'ı (20261115000001) henüz uygulanmadıysa
    // PostgREST sütunu tanımaz (PGRST204). İş yine açılsın; worker profile düşer.
    if (result.error?.code === "PGRST204") {
      console.warn("[api/ideas] jobs.report_language sütunu yok; migration 20261115000001 uygulanmalı");
      return admin.from("jobs").insert(job);
    }
    return result;
  };
  const [{ error: approveError }, { error: jobError }] = await Promise.all([
    admin.from("idea_versions").update({ approved_at: new Date().toISOString() }).eq("id", version.id),
    insertJob(),
  ]);
  if (approveError || jobError) {
    await rollback();
    return fail("createFailed", 500);
  }

  return Response.json({ id: idea.id }, { status: 201 });
}
