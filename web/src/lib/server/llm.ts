import "server-only";
import { selectLlmForUser, shortUserId, type ModelEnv } from "@sra/agents";
import { membershipOf } from "@/lib/orgs/server";

// Web rotalarında model ortamı: Claude, oturum kullanıcısı SRA_CLAUDE_USER_IDS listesindeyse
// (allowed_user) ya da kurumu claude_enabled ise (allowed_org); diğerleri ve oturumsuz
// istekler (paylaşım linki) legacy (not_allowed / no_user). Seçim loglanır: id'nin sadece
// ilk 8 karakteri, anahtar ve içerik yok.

export async function modelEnvForUser(userId: string | null | undefined, label: string): Promise<ModelEnv> {
  const membership = userId ? await membershipOf(userId) : null;
  const selected = selectLlmForUser(userId, process.env, { orgClaudeEnabled: membership?.org.claude_enabled === true });
  console.info(
    `[${label}] model sağlayıcı`,
    JSON.stringify({ user: shortUserId(userId), provider: selected.provider, reason: selected.reason }),
  );
  return selected.env;
}
