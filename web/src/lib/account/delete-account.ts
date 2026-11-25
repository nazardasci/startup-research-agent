// Hesap silme (saf çekirdek; test edilir). Sunucuda service role ile çalışır
// (lib/account/admin-store.ts). userId sadece doğrulanmış oturumdan gelir,
// istek gövdesinden asla.
//
// Sıra:
//   1. Storage'daki PDF'ler: "reports" bucket'ında <userId>/ klasörü.
//      Liste ne dönerse dönsün, sadece <userId>/ ile başlayan yollar silinir.
//   2. auth.users satırı. profiles, ideas (-> idea_versions -> jobs ->
//      agent_runs, sources, reports -> decisions) ve report_shares
//      "on delete cascade" ile birlikte silinir (supabase/migrations).

export type AccountStore = {
  /** Bucket'ta bu kullanıcının klasöründeki dosya yolları */
  listPdfPaths(userId: string): Promise<string[]>;
  removePdfs(paths: string[]): Promise<void>;
  /** auth.users satırını siler (veritabanı satırları cascade ile gider) */
  deleteUser(userId: string): Promise<void>;
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Silinecek PDF yolları: sadece kullanıcının kendi klasörü, ".." içermeyen */
export function ownPdfPaths(userId: string, paths: string[]): string[] {
  const prefix = `${userId}/`;
  return [...new Set(paths)].filter((path) => path.startsWith(prefix) && path.length > prefix.length && !path.includes(".."));
}

export async function deleteAccount(store: AccountStore, userId: string): Promise<{ removedPdfs: number }> {
  if (!UUID.test(userId)) throw new Error("Geçersiz kullanıcı id'si");
  const paths = ownPdfPaths(userId, await store.listPdfPaths(userId));
  if (paths.length) await store.removePdfs(paths);
  await store.deleteUser(userId);
  return { removedPdfs: paths.length };
}

/** İkinci onay: kullanıcı kendi e-postasını yazmalı (büyük/küçük harf ve boşluk önemsiz) */
export function confirmsEmail(typed: unknown, email: string | null): boolean {
  if (typeof typed !== "string" || !email) return false;
  return typed.trim().toLowerCase() === email.trim().toLowerCase();
}
