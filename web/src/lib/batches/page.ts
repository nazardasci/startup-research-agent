import "server-only";
import { notFound } from "next/navigation";
import { requireUser, type CurrentUser } from "@/lib/auth/user";
import { batchAccess } from "./server";

/**
 * Toplu değerlendirme sayfalarının girişi: oturum yoksa /login, hesap SRA_BATCH_USER_IDS
 * listesinde değilse ve bir kurumun üyesi değilse 404 (sayfanın varlığı bile gösterilmez).
 * Veriler yine RLS ile okunur (kendi grupları + kurum üyesiyse kurumun grupları).
 */
export async function requireBatchUser(): Promise<CurrentUser> {
  const user = await requireUser();
  if (!(await batchAccess(user.id)).ok) notFound();
  return user;
}
