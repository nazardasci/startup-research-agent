import { Suspense } from "react";
import Loading from "@/components/Loading";
import AppSidebar from "@/components/app/AppSidebar";
import RequireUser from "@/components/auth/RequireUser";

// (app) klasöründeki tüm sayfalar giriş gerektirir.
// 1. kontrol: proxy (giriş yoksa /login'e yönlendirir)
// 2. kontrol: burada RequireUser (sunucuda tekrar doğrular)
// 3. kontrol: veritabanında RLS (kullanıcı sadece kendi verisini görür)
export default function AppLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col md:flex-row">
      <AppSidebar />
      <main className="min-w-0 flex-1 px-5 py-8 sm:px-10 md:py-12">
        {/* Detaylı rapor (data-wide) geniş: kanvas ızgarası ve tablolar için */}
        <div className="mx-auto max-w-3xl has-[[data-wide]]:max-w-6xl">
          <Suspense fallback={<Loading />}>
            <RequireUser>{children}</RequireUser>
          </Suspense>
        </div>
      </main>
    </div>
  );
}
