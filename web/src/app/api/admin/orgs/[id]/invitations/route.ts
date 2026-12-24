import { z } from "zod";
import { inviteLink, requireAdminRequest } from "@/lib/orgs/admin";
import { InviteInputSchema } from "@/lib/orgs/admin-schemas";
import { generateInviteToken, inviteExpiresAt } from "@/lib/orgs/invite-token";
import { createAdminClient } from "@/lib/supabase/admin";

// POST /api/admin/orgs/[id]/invitations  { email, role, locale? }: davet oluşturur, linki döner.
// E-posta gönderilmez; yönetici linki kopyalayıp iletir. Token düz saklanmaz (sha256 özeti);
// link sadece bu yanıtta görünür.
const BodySchema = InviteInputSchema.extend({ locale: z.enum(["tr", "en"]).default("tr") });

export async function POST(request: Request, ctx: RouteContext<"/api/admin/orgs/[id]/invitations">) {
  const gate = await requireAdminRequest(request);
  if (gate instanceof Response) return gate;
  const { id } = await ctx.params;
  const body = BodySchema.safeParse(await request.json().catch(() => null));
  if (!z.uuid().safeParse(id).success || !body.success) return Response.json({ error: "invalidInput" }, { status: 400 });
  const { token, hash } = generateInviteToken();
  const { data, error } = await createAdminClient()
    .from("invitations")
    .insert({
      org_id: id,
      email: body.data.email,
      role: body.data.role,
      token_hash: hash,
      expires_at: inviteExpiresAt(new Date()),
      created_by: gate.userId,
    })
    .select("id")
    .single();
  if (error) {
    // 23503: kurum yok
    if (error.code === "23503") return Response.json({ error: "notFound" }, { status: 404 });
    console.error("[admin] davet oluşturulamadı:", error.code ?? error.message);
    return Response.json({ error: "failed" }, { status: 500 });
  }
  console.info("[admin] davet oluşturuldu", JSON.stringify({ org: id, invitation: data.id, by: gate.userId.slice(0, 8) }));
  return Response.json({ id: data.id, link: inviteLink(request, body.data.locale, token) }, { status: 201 });
}
