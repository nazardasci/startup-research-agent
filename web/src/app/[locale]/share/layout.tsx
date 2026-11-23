import Brand from "@/components/Brand";
import LocaleSwitcherSlot from "@/components/LocaleSwitcherSlot";

// Paylaşılan rapor (giriş yok): menü ve hesap bilgisi yok; sadece logo ve dil seçimi.
export default function ShareLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col">
      <header className="flex items-center justify-between gap-4 border-b border-border px-5 py-4 sm:px-10 print:hidden">
        <Brand />
        <LocaleSwitcherSlot />
      </header>
      <main className="min-w-0 flex-1 px-5 py-8 sm:px-10 md:py-12">
        <div className="mx-auto max-w-6xl">{children}</div>
      </main>
    </div>
  );
}
