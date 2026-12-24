// Kayıt ve yönetici kuralları (saf; test edilir; env sadece sunucuda okunur).
//
//   SRA_OPEN_SIGNUP=1    herkese açık kayıt (bugünkü davranış). Yoksa / başka değerse KAPALI:
//                        /signup sadece geçerli davet linkiyle (/invite/<token>) çalışır.
//                        Veritabanı tarafı: app_settings.open_signup (mobil kaydı da kapatır;
//                        açık kayıt için ikisi birlikte açılır, docs/orgs.md).
//   SRA_ADMIN_USER_IDS   virgülle ayrılmış user id'ler: /admin ve /api/admin/* (değilse 404).

type Env = Record<string, string | undefined>;

export const isOpenSignup = (env: Env): boolean => env.SRA_OPEN_SIGNUP?.trim() === "1";

function idList(raw: string | undefined): ReadonlySet<string> {
  return new Set(
    (raw ?? "")
      .split(",")
      .map((id) => id.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function isAdminUser(userId: string | null | undefined, env: Env): boolean {
  if (!userId) return false;
  return idList(env.SRA_ADMIN_USER_IDS).has(userId.trim().toLowerCase());
}
