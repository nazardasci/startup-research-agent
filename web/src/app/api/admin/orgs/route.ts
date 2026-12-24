import { requireAdminRequest } from "@/lib/orgs/admin";
import { OrgInputSchema } from "@/lib/orgs/admin-schemas";
import { createAdminClient } from "@/lib/supabase/admin";

// POST /api/admin/orgs: kurum oluştur (sadece yönetici; diğerlerine 404).
export async function POST(request: Request) {
  const gate = await requireAdminRequest(request);
  if (gate instanceof Response) return gate;
  const body = OrgInputSchema.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "invalidInput" }, { status: 400 });
  const { data, error } = await createAdminClient().from("organizations").insert(body.data).select("id").single();
  if (error) {
    console.error("[admin] kurum oluşturulamadı:", error.code ?? error.message);
    return Response.json({ error: "failed" }, { status: 500 });
  }
  console.info("[admin] kurum oluşturuldu", JSON.stringify({ org: data.id, by: gate.userId.slice(0, 8) }));
  return Response.json({ id: data.id }, { status: 201 });
}
