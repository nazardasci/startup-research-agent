import "server-only";
import { startOfDayIso } from "@/lib/ideas/day";
import { createAdminClient } from "@/lib/supabase/admin";
import type { DocUsageStore } from "./doc-quota";

// Belge özeti kullanım kayıtları (supabase/migrations/20261203000002_*.sql).
// Tabloya sadece service role erişir; satırda sadece kullanıcı ve zaman var:
// dosya, dosya adı ya da metin saklanmaz.

export function docUsageStore(now = () => new Date()): DocUsageStore {
  const admin = createAdminClient();
  return {
    async countToday(userId) {
      const { count, error } = await admin
        .from("document_summary_usage")
        .select("id", { count: "exact", head: true })
        .eq("user_id", userId)
        .gte("created_at", startOfDayIso(now()));
      if (error) throw new Error(`document_summary_usage okunamadı: ${error.message}`);
      return count ?? 0;
    },
    async insert(userId) {
      const { data, error } = await admin.from("document_summary_usage").insert({ user_id: userId }).select("id").single();
      if (error || !data) throw new Error(`document_summary_usage yazılamadı: ${error?.message}`);
      return data.id as string;
    },
    async remove(id) {
      await admin.from("document_summary_usage").delete().eq("id", id);
    },
  };
}
