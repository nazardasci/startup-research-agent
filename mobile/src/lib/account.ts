import { File, Paths } from "expo-file-system";
import * as Sharing from "expo-sharing";
import {
  exportFileName,
  fetchAccountOverview,
  fetchShareLinks,
  revokeShare,
  updateProfile,
  type AccountOverview,
  type ProfileUpdate,
  type ShareLinkItem,
} from "../../../web/src/lib/account/queries.ts";
import { fetchQuota, type QuotaView } from "./api";
import { env } from "./env";
import { postJson } from "./http";
import { supabase } from "./supabase";
import type { Locale } from "./translate";

// Ayarlar sekmesi. Okuma ve basit güncellemeler (profil, paylaşım iptali)
// kullanıcının oturumuyla doğrudan Supabase'e (RLS: sadece kendi satırları;
// sorgular web ile aynı dosyadan). Şifre, veri indirme ve hesap silme web
// API'sinde (Authorization: Bearer); secret key telefona hiç gelmez.

export type { AccountOverview, ShareLinkItem } from "../../../web/src/lib/account/queries.ts";

/** quota: GET /api/quota (limitler sunucuda); okunamazsa null, Kullanım bölümü toplamları yine gösterir */
export type AccountScreen = { overview: AccountOverview; shares: ShareLinkItem[]; quota: QuotaView | null };

async function session() {
  const { data } = await supabase.auth.getSession();
  if (!data.session) throw new Error("Oturum yok");
  return data.session;
}

export async function fetchAccountScreen(locale: Locale): Promise<AccountScreen> {
  const { user } = await session();
  const [overview, shares, quota] = await Promise.all([
    fetchAccountOverview(supabase, user.id),
    fetchShareLinks(supabase, locale),
    fetchQuota(),
  ]);
  return { overview, shares, quota };
}

export async function saveProfile(update: ProfileUpdate): Promise<boolean> {
  const { user } = await session();
  return updateProfile(supabase, user.id, update);
}

export async function revokeShareLink(shareId: string, locale: Locale): Promise<ShareLinkItem[]> {
  await revokeShare(supabase, shareId);
  return fetchShareLinks(supabase, locale);
}

/** Tüm cihazlardan çıkış (bu telefon dahil) */
export async function signOutEverywhere(): Promise<void> {
  await supabase.auth.signOut({ scope: "global" });
}

// ---------- Web API'si (SettingsPage.errors.*) ----------

export const PASSWORD_ERRORS = [
  "unauthorized",
  "invalidInput",
  "passwordRequired",
  "passwordTooShort",
  "passwordTooLong",
  "samePassword",
  "wrongPassword",
  "weakPassword",
  "rateLimited",
  "failed",
] as const;
export type PasswordError = (typeof PASSWORD_ERRORS)[number];

async function token() {
  return (await session()).access_token;
}

export async function changePassword(currentPassword: string, newPassword: string) {
  return postJson<{ ok: true }, PasswordError>(
    fetch,
    `${env.apiUrl}/api/account/password`,
    await token(),
    { currentPassword, newPassword },
    "failed",
    PASSWORD_ERRORS,
  );
}

export const DELETE_ERRORS = ["unauthorized", "emailMismatch", "failed"] as const;
export type DeleteError = (typeof DELETE_ERRORS)[number];

/** Hesabı kalıcı olarak siler (sunucu: PDF'ler + tüm satırlar); başarılıysa bu telefondaki oturum da kapanır */
export async function deleteAccount(confirmEmail: string) {
  const result = await postJson<{ ok: true }, DeleteError>(
    fetch,
    `${env.apiUrl}/api/account/delete`,
    await token(),
    { confirmEmail },
    "failed",
    DELETE_ERRORS,
  );
  if (result.ok) await supabase.auth.signOut({ scope: "local" }).catch(() => {});
  return result;
}

/** "Verilerimi indir": JSON sunucudan alınır, önbelleğe yazılır ve paylaşım menüsü açılır */
export async function exportMyData(dialogTitle: string): Promise<"ok" | "unauthorized" | "failed"> {
  let response: Response;
  try {
    response = await fetch(`${env.apiUrl}/api/account/export`, { headers: { Authorization: `Bearer ${await token()}` } });
  } catch {
    return "failed";
  }
  if (response.status === 401) return "unauthorized";
  if (!response.ok) return "failed";
  const file = new File(Paths.cache, exportFileName());
  file.create({ overwrite: true });
  file.write(await response.text());
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(file.uri, { mimeType: "application/json", UTI: "public.json", dialogTitle });
  }
  return "ok";
}
