import { BatchCriteriaSetSchema, DEFAULT_CRITERIA_SET } from "@sra/agents/batch-criteria";
import { z } from "zod";
import { MAX_BATCH_NAME_CHARS } from "@/lib/batches/access";
import { authorizeBatchRequest, batchFail } from "@/lib/batches/server";
import type { CreateBatchResponse } from "@/lib/batches/types";

// POST /api/batches: yeni değerlendirme grubu { name, criteria }. Sadece izinli
// hesaplar (SRA_BATCH_USER_IDS; diğerleri 403). Kayıt kullanıcının oturumuyla
// (RLS): owner_id veritabanında auth.uid() olur.
//
// criteria: grubun kriter seti (6 hazır kriterden seçilenler + en fazla 4 özel
// kriter, önem 1-5; toplam 1-10). Sunucuda zod ile doğrulanır (özel kriter adı /
// açıklaması: uzunluk ve karakter sınırı; kullanıcı metnidir). Gönderilmezse
// varsayılan set (6 hazır kriter, hepsi "Orta"). Grup açıldıktan sonra değişmez.

const BodySchema = z.object({
  name: z.string().trim().min(1).max(MAX_BATCH_NAME_CHARS),
  criteria: BatchCriteriaSetSchema.optional(),
});

export async function POST(request: Request) {
  const auth = await authorizeBatchRequest(request);
  if (auth instanceof Response) return auth;

  const parsed = BodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return batchFail("invalidInput");

  const { data, error } = await auth.supabase
    .from("evaluation_batches")
    .insert({ name: parsed.data.name, criteria: parsed.data.criteria ?? DEFAULT_CRITERIA_SET })
    .select("id")
    .single();
  if (error || !data) {
    // 42703 / PGRST204: criteria sütunu yok
    const missingColumn = error?.code === "42703" || error?.code === "PGRST204";
    console.error("[batches] grup açılamadı:", error?.code ?? "no data", missingColumn ? "(migration 20261216000001 uygulanmalı)" : "");
    return batchFail("createFailed");
  }
  return Response.json({ status: "created", id: data.id as string } satisfies CreateBatchResponse, { status: 201 });
}
