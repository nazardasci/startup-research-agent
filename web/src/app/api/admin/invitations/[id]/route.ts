import { z } from "zod";
import { requireAdminRequest } from "@/lib/orgs/admin";
import { createAdminClient } from "@/lib/supabase/admin";

// DELETE /api/admin/invitations/[id]: daveti iptal eder (revoked_at; kayıt silinmez).
// Kullanılmış davet iptal edilemez (üyelik kalır).
export async function DELETE(request: Request, ctx: RouteContext<"/api/admin/invitations/[id]">) {
  const gate = await requireAdminRequest(request);
  if (gate instanceof Response) return gate;
  const { id } = await ctx.params;
  if (!z.uuid().safeParse(id).success) return Response.json({ error: "invalidInput" }, { status: 400 });
  const { data, error } = await createAdminClient()
    .from("invitations")
    .update({ revoked_at: new Date().toISOString() })
    .eq("id", id)
    .is("accepted_at", null)
    .is("revoked_at", null)
    .select("id");
  if (error) {
    console.error("[admin] davet iptal edilemedi:", error.code ?? error.message);
    return Response.json({ error: "failed" }, { status: 500 });
  }
  if (!data?.length) return Response.json({ error: "notFound" }, { status: 404 });
  console.info("[admin] davet iptal edildi", JSON.stringify({ invitation: id, by: gate.userId.slice(0, 8) }));
  return Response.json({ ok: true });
}
