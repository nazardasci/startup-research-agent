import { useTranslations } from "next-intl";
import Brand from "@/components/Brand";
import LocaleSwitcherSlot from "@/components/LocaleSwitcherSlot";
import SampleReport from "@/components/SampleReport";

// Giriş / kayıt / hata sayfalarının düzeni:
// solda form, sağda (mobilde formun altında) statik örnek rapor parçası.
export default function AuthLayout({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  const t = useTranslations("AuthLayout");

  return (
    <div className="grid flex-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
      {/* Sol: form */}
      <main className="flex flex-col px-5 py-6 sm:px-10 lg:px-16">
        <div className="flex items-center justify-between gap-4">
          <Brand />
          <LocaleSwitcherSlot />
        </div>

        <div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-12">
          <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">{title}</h1>
          {description && <p className="mt-2 text-muted-foreground">{description}</p>}
          <div className="mt-8">{children}</div>
        </div>
      </main>

      {/* Sağ: örnek rapor parçası */}
      <aside
        aria-label={t("asideLabel")}
        className="faint-grid flex items-center border-t border-border bg-card px-5 py-12 sm:px-10 lg:border-t-0 lg:border-l lg:px-16"
      >
        <div className="mx-auto w-full max-w-md">
          <p className="mb-4 text-sm text-muted-foreground">{t("asideIntro")}</p>
          <SampleReport className="bg-background" />
        </div>
      </aside>
    </div>
  );
}
