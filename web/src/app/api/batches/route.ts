import { z } from "zod";
import { MAX_BATCH_NAME_CHARS } from "@/lib/batches/access";
import { authorizeBatchRequest, batchFail } from "@/lib/batches/server";
import type { CreateBatchResponse } from "@/lib/batches/types";

// POST /api/batches: yeni değerlendirme grubu { name }. Sadece izinli hesaplar
// (SRA_BATCH_USER_IDS; diğerleri 403). Kayıt kullanıcının oturumuyla (RLS):
// owner_id veritabanında auth.uid() olur.

const BodySchema = z.object({ name: z.string().trim().min(1).max(MAX_BATCH_NAME_CHARS) });

export async function POST(request: Request) {
  const auth = await authorizeBatchRequest(request);
  if (auth instanceof Response) return auth;

  const parsed = BodySchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return batchFail("invalidInput");

  const { data, error } = await auth.supabase
    .from("evaluation_batches")
    .insert({ name: parsed.data.name })
    .select("id")
    .single();
  if (error || !data) {
    console.error("[batches] grup açılamadı:", error?.code ?? "no data");
    return batchFail("createFailed");
  }
  return Response.json({ status: "created", id: data.id as string } satisfies CreateBatchResponse, { status: 201 });
}
