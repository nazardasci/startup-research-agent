import { describeError, getTaskModel, MAX_ROUNDS, runDefineStep } from "@sra/agents";
import { modelEnvForUser } from "@/lib/server/llm";
import { IdeaDefinitionSchema, ReportLanguageSchema, type IdeaDefinition } from "@sra/shared";
import { z } from "zod";
import { checkDailyQuota, DEEP_BUDGET_USD, insertJob, SCAN_BUDGET_USD, type JobQuotaOptions, type Locale } from "@/lib/ideas/jobs";
import { batchQuotaOptions } from "@/lib/batches/server";
import { MAX_IMPROVE_ROUNDS } from "@/lib/ideas/decision";
import { quotaDeniedBody, type QuotaDenied } from "@/lib/ideas/quota";
import { definitionChanges } from "@/lib/ideas/versions";
import { isTerminal } from "@/lib/jobs/progress";
import { createAdminClient } from "@/lib/supabase/admin";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createRequestClient } from "@/lib/supabase/request";

// POST /api/ideas/[id]/decision: ön rapordan sonra kullanıcının kararı.
//   reject  -> decisions + ideas.status "archived"
//   improve -> pivot ya da serbest metinden yeni tanım (tanım adımı, Groq) ->
//              yeni idea_version + yeni scan işi; en fazla 2 tur (ideas.improve_rounds)
//   accept  -> decisions + ideas.status "accepted" + "deep" iş kuyruğa
//   retry   -> son versiyonun taraması rapor üretemediyse aynı versiyona yeni
//              scan işi (karar yazılmaz, iyileştirme turu harcanmaz)
// Karar sadece fikrin son versiyonunun ön raporu için ve bir kez verilir
// (decisions_report_id_key). Önce karar yazılır (kilit gibi); sonraki adım
// başarısız olursa karar ve yeni kayıtlar service role ile geri alınır.
// Hata kodları IdeaDetailPage.decision.errors.* çeviri anahtarlarıdır.

const BodySchema = z.discriminatedUnion("choice", [
  z.object({ choice: z.literal("reject"), reportId: z.uuid() }),
  z.object({ choice: z.literal("accept"), reportId: z.uuid(), locale: ReportLanguageSchema.optional() }),
  z.object({
    choice: z.literal("improve"),
    reportId: z.uuid(),
    locale: ReportLanguageSchema,
    change: z.string().trim().min(3).max(1000),
  }),
  z.object({ choice: z.literal("retry"), locale: ReportLanguageSchema }),
]);

export type DecisionError =
  | "unauthorized"
  | "invalidInput"
  | "notFound"
  | "alreadyDecided"
  | "noRoundsLeft"
  | "dailyLimit"
  | "dailyDeepLimit"
  | "globalLimit"
  | "orgMonthlyLimit"
  | "orgMonthlyDeepLimit"
  | "orgBudget"
  | "improveFailed"
  | "noChange"
  | "scanRunning"
  | "failed";

function fail(error: DecisionError, status: number, extra: Record<string, unknown> = {}) {
  return Response.json({ error, ...extra }, { status });
}

/** Kota reddi: 429 { error: "dailyLimit" | "dailyDeepLimit", used, limit } ya da { error: "globalLimit" } */
function quotaFail(denied: QuotaDenied) {
  return Response.json(quotaDeniedBody(denied), { status: 429 });
}

const UNIQUE_VIOLATION = "23505";

const LABELS: Record<Locale, { current: string; change: string; fields: Record<string, string> }> = {
  tr: {
    current: "Mevcut fikir",
    change: "Kullanıcının istediği değişiklik (fikri buna göre güncelle, diğer bilgileri koru)",
    fields: {
      title: "Başlık",
      problem: "Problem",
      target_customer: "Hedef müşteri",
      solution: "Çözüm",
      value_proposition: "Değer önerisi",
      sector: "Sektör",
      geography: "Coğrafya",
      revenue_model: "Gelir modeli",
      stage: "Aşama",
      technology: "Teknoloji",
      team_resources: "Ekip ve kaynaklar",
    },
  },
  en: {
    current: "Current idea",
    change: "Change requested by the user (update the idea accordingly, keep everything else)",
    fields: {
      title: "Title",
      problem: "Problem",
      target_customer: "Target customer",
      solution: "Solution",
      value_proposition: "Value proposition",
      sector: "Sector",
      geography: "Geography",
      revenue_model: "Revenue model",
      stage: "Stage",
      technology: "Technology",
      team_resources: "Team and resources",
    },
  },
  es: {
    current: "Idea actual",
    change: "Cambio que pide el usuario (actualiza la idea en consecuencia y conserva lo demás)",
    fields: {
      title: "Título",
      problem: "Problema",
      target_customer: "Cliente objetivo",
      solution: "Solución",
      value_proposition: "Propuesta de valor",
      sector: "Sector",
      geography: "Geografía",
      revenue_model: "Modelo de ingresos",
      stage: "Etapa",
      technology: "Tecnología",
      team_resources: "Equipo y recursos",
    },
  },
  ru: {
    current: "Текущая идея",
    change: "Изменение, которое просит пользователь (обнови идею с его учётом, остальное сохрани)",
    fields: {
      title: "Название",
      problem: "Проблема",
      target_customer: "Целевой клиент",
      solution: "Решение",
      value_proposition: "Ценностное предложение",
      sector: "Отрасль",
      geography: "География",
      revenue_model: "Модель дохода",
      stage: "Стадия",
      technology: "Технология",
      team_resources: "Команда и ресурсы",
    },
  },
};

/** Tanım adımına verilecek metin: mevcut tanım + istenen değişiklik */
function improvementText(definition: IdeaDefinition, change: string, locale: Locale): string {
  const labels = LABELS[locale];
  const lines = Object.entries(labels.fields)
    .map(([key, label]) => [label, definition[key as keyof IdeaDefinition]] as const)
    .filter(([, value]) => typeof value === "string" && value.trim())
    .map(([label, value]) => `${label}: ${value}`);
  return `${labels.current}:\n${lines.join("\n")}\n\n${labels.change}:\n${change}`;
}

export async function POST(request: Request, ctx: RouteContext<"/api/ideas/[id]/decision">) {
  const { id: ideaId } = await ctx.params;
  // Oturum: çerez (web) ya da "Authorization: Bearer <token>" (mobil)
  const { supabase, userId } = await createRequestClient(request);
  if (!userId) return fail("unauthorized", 401);

  const parsed = BodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success || !z.uuid().safeParse(ideaId).success) return fail("invalidInput", 400);
  const body = parsed.data;
  // Karar sadece fikrin sahibine: kurum üyesi başkasının fikrini RLS ile OKUYABİLİR ama karar veremez
  const { data: owned } = await supabase.from("ideas").select("id").eq("id", ideaId).eq("user_id", userId).maybeSingle();
  if (!owned) return fail("notFound", 404);
  // Toplu değerlendirme: izinli hesabın gruptaki fikrinde günlük kota yok (lib/batches/server.ts)
  const quotaOptions = await batchQuotaOptions(supabase, userId, ideaId);
  if (body.choice === "retry") return retryScan(supabase, ideaId, userId, body.locale, quotaOptions);

  // RLS: sadece kendi fikri, versiyonları ve raporları okunur
  const [{ data: idea }, { data: latest }, { data: report }] = await Promise.all([
    supabase.from("ideas").select("id, status, improve_rounds").eq("id", ideaId).maybeSingle(),
    supabase
      .from("idea_versions")
      .select("id, version_no, definition")
      .eq("idea_id", ideaId)
      .order("version_no", { ascending: false })
      .limit(1)
      .maybeSingle(),
    supabase.from("reports").select("id, idea_version_id, kind").eq("id", body.reportId).maybeSingle(),
  ]);
  if (!idea || !latest || !report || report.kind !== "preliminary") return fail("notFound", 404);
  // Sadece son versiyonun raporu ve henüz karar verilmemiş (taslak) fikir
  if (report.idea_version_id !== latest.id || idea.status !== "draft") return fail("alreadyDecided", 409);

  const admin = createAdminClient();
  const note = body.choice === "improve" ? body.change : null;
  const decide = async () => {
    const { data, error } = await supabase
      .from("decisions")
      .insert({ idea_id: ideaId, report_id: report.id, choice: body.choice, note })
      .select("id")
      .single();
    if (error?.code === UNIQUE_VIOLATION) return { conflict: true as const };
    if (error || !data) throw new Error(`decisions: ${error?.message}`);
    return { id: data.id as string };
  };
  const undoDecision = (id: string) => admin.from("decisions").delete().eq("id", id);

  try {
    if (body.choice === "reject") {
      const decision = await decide();
      if ("conflict" in decision) return fail("alreadyDecided", 409);
      const { error } = await supabase.from("ideas").update({ status: "archived" }).eq("id", ideaId);
      if (error) {
        await undoDecision(decision.id);
        return fail("failed", 500);
      }
      return Response.json({ ok: true });
    }

    if (body.choice === "improve" && idea.improve_rounds >= MAX_IMPROVE_ROUNDS) return fail("noRoundsLeft", 409);

    // accept -> derin araştırma kotası; improve -> tarama kotası (model çağrısından önce)
    const quota = await checkDailyQuota(supabase, userId, body.choice === "accept" ? "deep" : "scan", body.locale, undefined, quotaOptions);
    if (!quota.ok) return quota.error === "createFailed" ? fail("failed", 500) : quotaFail(quota);

    if (body.choice === "accept") {
      const decision = await decide();
      if ("conflict" in decision) return fail("alreadyDecided", 409);
      const { error: jobError, denied } = await insertJob(
        admin,
        { idea_version_id: latest.id, type: "deep", budget_usd: DEEP_BUDGET_USD },
        quota.reportLanguage,
        userId,
        quotaOptions,
      );
      const { error: statusError } = jobError
        ? { error: jobError }
        : await supabase.from("ideas").update({ status: "accepted" }).eq("id", ideaId);
      if (jobError || statusError) {
        await admin.from("jobs").delete().eq("idea_version_id", latest.id).eq("type", "deep").eq("status", "queued");
        await undoDecision(decision.id);
        return denied ? quotaFail(denied) : fail("failed", 500);
      }
      return Response.json({ ok: true });
    }

    // improve: önce yeni tanım (model), sonra kayıtlar
    const current = IdeaDefinitionSchema.safeParse(latest.definition);
    if (!current.success) return fail("improveFailed", 500);
    let definition: IdeaDefinition;
    try {
      const result = await runDefineStep({
        text: improvementText(current.data, body.change, body.locale),
        locale: body.locale,
        // Son tur: soru sorulmaz, doğrudan tanım döner
        round: MAX_ROUNDS,
      }, { model: getTaskModel("define", await modelEnvForUser(userId, "define")) });
      if (result.status !== "definition") return fail("improveFailed", 422);
      definition = result.definition;
      // Tanım aynı kaldıysa tur ve tarama hakkı boşa gitmesin
      if (definitionChanges(current.data, definition).length === 0) return fail("noChange", 422);
    } catch (error) {
      console.error("[decision] improve define failed:", JSON.stringify(describeError(error)));
      return fail("improveFailed", 502);
    }

    const decision = await decide();
    if ("conflict" in decision) return fail("alreadyDecided", 409);
    const { data: version, error: versionError } = await supabase
      .from("idea_versions")
      .insert({ idea_id: ideaId, version_no: latest.version_no + 1, definition })
      .select("id")
      .single();
    if (versionError || !version) {
      await undoDecision(decision.id);
      return versionError?.code === UNIQUE_VIOLATION ? fail("alreadyDecided", 409) : fail("failed", 500);
    }
    const [{ error: approveError }, { error: jobError, denied }, { error: roundError }] = await Promise.all([
      admin.from("idea_versions").update({ approved_at: new Date().toISOString() }).eq("id", version.id),
      insertJob(admin, { idea_version_id: version.id, type: "scan", budget_usd: SCAN_BUDGET_USD }, quota.reportLanguage, userId, quotaOptions),
      admin.from("ideas").update({ improve_rounds: idea.improve_rounds + 1 }).eq("id", ideaId),
    ]);
    if (approveError || jobError || roundError) {
      // Versiyon silinince işi de silinir (cascade)
      await admin.from("idea_versions").delete().eq("id", version.id);
      if (!roundError) await admin.from("ideas").update({ improve_rounds: idea.improve_rounds }).eq("id", ideaId);
      await undoDecision(decision.id);
      return denied ? quotaFail(denied) : fail("failed", 500);
    }
    return Response.json({ ok: true }, { status: 201 });
  } catch (error) {
    console.error("[decision] failed:", JSON.stringify(describeError(error)));
    return fail("failed", 500);
  }
}

/** Rapor üretemeyen son taramayı yeniler; fikir bu durumda karar verilemeden kilitli kalırdı */
async function retryScan(
  supabase: SupabaseClient,
  ideaId: string,
  userId: string,
  locale: Locale,
  quotaOptions: JobQuotaOptions,
) {
  try {
    const [{ data: idea }, { data: latest }] = await Promise.all([
      supabase.from("ideas").select("status").eq("id", ideaId).maybeSingle(),
      supabase
        .from("idea_versions")
        .select("id, jobs ( id, type, status, created_at )")
        .eq("idea_id", ideaId)
        .order("version_no", { ascending: false })
        .limit(1)
        .maybeSingle(),
    ]);
    if (!idea || !latest) return fail("notFound", 404);
    if (idea.status !== "draft") return fail("alreadyDecided", 409);
    const scans = (latest.jobs as { id: string; type: string; status: string; created_at: string }[])
      .filter((job) => job.type === "scan")
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    if (!scans.length) return fail("notFound", 404);
    if (scans.some((job) => !isTerminal(job.status))) return fail("scanRunning", 409);
    const { data: report } = await supabase
      .from("reports")
      .select("id")
      .eq("job_id", scans[0].id)
      .eq("kind", "preliminary")
      .maybeSingle();
    if (report) return fail("alreadyDecided", 409);

    const quota = await checkDailyQuota(supabase, userId, "scan", locale, undefined, quotaOptions);
    if (!quota.ok) return quota.error === "createFailed" ? fail("failed", 500) : quotaFail(quota);
    const { error, denied } = await insertJob(
      createAdminClient(),
      { idea_version_id: latest.id, type: "scan", budget_usd: SCAN_BUDGET_USD },
      quota.reportLanguage,
      userId,
      quotaOptions,
    );
    if (error) return denied ? quotaFail(denied) : fail("failed", 500);
    return Response.json({ ok: true }, { status: 201 });
  } catch (error) {
    console.error("[decision] retry failed:", JSON.stringify(describeError(error)));
    return fail("failed", 500);
  }
}
