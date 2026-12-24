import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

// Kurum grubunu açan üyelerin adları (profiles.name). profiles RLS'i başkasının profilini
// göstermediği için service role ile okunur; çağıran, id'leri kullanıcının RLS ile görebildiği
// kurum gruplarından almalıdır (başka veri sızmaz: sadece ad).

export async function ownerNames(userIds: readonly string[]): Promise<Map<string, string>> {
  const ids = [...new Set(userIds)];
  if (!ids.length) return new Map();
  const { data, error } = await createAdminClient().from("profiles").select("id, name").in("id", ids);
  if (error) {
    console.error("[orgs] üye adları okunamadı:", error.code ?? error.message);
    return new Map();
  }
  return new Map(((data as { id: string; name: string | null }[] | null) ?? []).filter((p) => p.name).map((p) => [p.id, p.name as string]));
}
