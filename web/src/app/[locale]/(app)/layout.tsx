import { Suspense } from "react";
import Brand from "@/components/Brand";
import LocaleSwitcher from "@/components/LocaleSwitcher";
import Loading from "@/components/Loading";
import RequireUser from "@/components/auth/RequireUser";
import SignOutButton from "@/components/auth/SignOutButton";
import { buttonVariants } from "@/components/ui/button";

// (app) klasöründeki tüm sayfalar giriş gerektirir.
// 1. kontrol: proxy (giriş yoksa /login'e yönlendirir)
// 2. kontrol: burada RequireUser (sunucuda tekrar doğrular)
// 3. kontrol: veritabanında RLS (kullanıcı sadece kendi verisini görür)
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col">
      {/* Geçici üst çubuk: Adım 3'te sol menüye dönüşecek */}
      <header className="flex items-center justify-between gap-4 border-b border-border bg-card px-4 py-3 sm:px-6">
        <Brand />
        <div className="flex items-center gap-2">
          <LocaleSwitcher />
          <SignOutButton className={buttonVariants({ variant: "ghost" })} />
        </div>
      </header>
      <main className="flex-1 px-4 py-8 sm:px-8">
        <Suspense fallback={<Loading />}>
          <RequireUser>{children}</RequireUser>
        </Suspense>
      </main>
    </div>
  );
}
