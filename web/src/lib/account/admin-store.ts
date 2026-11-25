import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import type { AccountStore } from "./delete-account";

// Hesap silmenin service role ile çalışan kısmı. Sadece sunucuda.
const BUCKET = "reports";
const PAGE = 100;

export function adminAccountStore(): AccountStore {
  const admin = createAdminClient();
  const storage = admin.storage.from(BUCKET);
  return {
    async listPdfPaths(userId) {
      const paths: string[] = [];
      for (let offset = 0; ; offset += PAGE) {
        const { data, error } = await storage.list(userId, { limit: PAGE, offset });
        if (error) throw new Error(`PDF'ler listelenemedi: ${error.message}`);
        // Klasör kayıtlarının id'si yok; sadece dosyalar
        paths.push(...(data ?? []).filter((item) => item.id).map((item) => `${userId}/${item.name}`));
        if (!data || data.length < PAGE) return paths;
      }
    },
    async removePdfs(paths) {
      for (let i = 0; i < paths.length; i += PAGE) {
        const { error } = await storage.remove(paths.slice(i, i + PAGE));
        if (error) throw new Error(`PDF'ler silinemedi: ${error.message}`);
      }
    },
    async deleteUser(userId) {
      const { error } = await admin.auth.admin.deleteUser(userId);
      if (error) throw new Error(`Kullanıcı silinemedi: ${error.message}`);
    },
  };
}
