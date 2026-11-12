import { requireUser } from "@/lib/auth/user";

// Korumalı içerik: kullanıcı sunucuda doğrulanmadan çocuklar gösterilmez.
// Giriş yoksa /login'e yönlendirir. Çerez okuduğu için <Suspense> içinde kullanın.
export default async function RequireUser({ children }: { children: React.ReactNode }) {
  await requireUser();
  return <>{children}</>;
}
