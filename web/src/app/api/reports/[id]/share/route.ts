import { describeError } from "@sra/agents";
import { z } from "zod";
import { generateShareToken, hashShareToken, shareExpiry, SHARE_DURATIONS } from "@/lib/share/token";
import { createRequestClient } from "@/lib/supabase/request";

// POST /api/reports/[id]/share  { days: 1 | 7 | 30 } -> { token }
// Mobil uygulama için paylaşım linki oluşturur (web aynı işi Server Action ile
// yapar: lib/share/actions.ts). Oturum: çerez ya da "Authorization: Bearer".
// Kayıt kullanıcının kendi istemcisiyle eklenir; RLS raporun sahibini ve
// türünü (full) kontrol eder. Token sadece bu yanıtta döner, veritabanında özeti var.

const BodySchema = z.object({
  days: z.union(SHARE_DURATIONS.map((d) => z.literal(d)) as [z.ZodLiteral<1>, z.ZodLiteral<7>, z.ZodLiteral<30>]),
});

export async function POST(request: Request, ctx: RouteContext<"/api/reports/[id]/share">) {
  const { id } = await ctx.params;
  const body = BodySchema.safeParse(await request.json().catch(() => null));
  if (!z.uuid().safeParse(id).success || !body.success) {
    return Response.json({ error: "invalidInput" }, { status: 400 });
  }

  const { supabase, userId } = await createRequestClient(request);
  if (!userId) return Response.json({ error: "unauthorized" }, { status: 401 });

  const token = generateShareToken();
  try {
    const { error } = await supabase.from("report_shares").insert({
      report_id: id,
      token_hash: hashShareToken(token),
      expires_at: shareExpiry(body.data.days).toISOString(),
    });
    if (error) throw new Error(`Paylaşım oluşturulamadı: ${error.message}`);
    return Response.json({ token });
  } catch (error) {
    console.error("[share] create failed:", JSON.stringify(describeError(error)));
    return Response.json({ error: "failed" }, { status: 500 });
  }
}
