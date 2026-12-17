import "server-only";
import { selectLlmForUser, shortUserId, type ModelEnv } from "@sra/agents";

// Web rotalarında model ortamı: Claude sadece SRA_CLAUDE_USER_IDS listesindeki
// oturum kullanıcısı için (selectLlmForUser); diğerleri ve oturumsuz istekler
// (paylaşım linki) legacy. Seçim loglanır: id'nin sadece ilk 8 karakteri,
// anahtar ve içerik yok.

export function modelEnvForUser(userId: string | null | undefined, label: string): ModelEnv {
  const selected = selectLlmForUser(userId, process.env);
  console.info(
    `[${label}] model sağlayıcı`,
    JSON.stringify({ user: shortUserId(userId), provider: selected.provider, reason: selected.reason }),
  );
  return selected.env;
}
