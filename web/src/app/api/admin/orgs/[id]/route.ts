import { z } from "zod";
import { requireAdminRequest } from "@/lib/orgs/admin";
import { OrgPatchSchema } from "@/lib/orgs/admin-schemas";
import { createAdminClient } from "@/lib/supabase/admin";

// PATCH /api/admin/orgs/[id]: kurum ayarları (ad, bölge, kotalar, bütçe, claude_enabled).
export async function PATCH(request: Request, ctx: RouteContext<"/api/admin/orgs/[id]">) {
  const gate = await requireAdminRequest(request);
  if (gate instanceof Response) return gate;
  const { id } = await ctx.params;
  const body = OrgPatchSchema.safeParse(await request.json().catch(() => null));
  if (!z.uuid().safeParse(id).success || !body.success) return Response.json({ error: "invalidInput" }, { status: 400 });
  const { data, error } = await createAdminClient().from("organizations").update(body.data).eq("id", id).select("id");
  if (error) {
    console.error("[admin] kurum güncellenemedi:", error.code ?? error.message);
    return Response.json({ error: "failed" }, { status: 500 });
  }
  if (!data?.length) return Response.json({ error: "notFound" }, { status: 404 });
  console.info("[admin] kurum güncellendi", JSON.stringify({ org: id, fields: Object.keys(body.data), by: gate.userId.slice(0, 8) }));
  return Response.json({ ok: true });
}
