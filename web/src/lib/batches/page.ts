import "server-only";
import { notFound } from "next/navigation";
import { requireUser, type CurrentUser } from "@/lib/auth/user";
import { isBatchUser } from "./access";

/**
 * Toplu değerlendirme sayfalarının girişi: oturum yoksa /login, hesap
 * SRA_BATCH_USER_IDS listesinde değilse 404 (sayfanın varlığı bile gösterilmez).
 * Veriler yine RLS ile okunur (kullanıcı sadece kendi gruplarını görür).
 */
export async function requireBatchUser(): Promise<CurrentUser> {
  const user = await requireUser();
  if (!isBatchUser(user.id, process.env)) notFound();
  return user;
}
