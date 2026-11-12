import { useTranslations } from "next-intl";
import Brand from "@/components/Brand";
import LocaleSwitcher from "@/components/LocaleSwitcher";
import { Card, CardContent, CardDescription, CardHeader } from "@/components/ui/card";

// Giriş / kayıt / hata sayfalarının ortak düzeni:
// üstte logo + slogan, ortada kart, altta TR/EN seçici
export default function AuthCard({
  title,
  description,
  children,
}: {
  title: string;
  description?: string;
  children: React.ReactNode;
}) {
  const t = useTranslations("Brand");

  return (
    <main className="flex flex-1 flex-col items-center justify-center px-4 py-10 sm:py-16">
      <div className="w-full max-w-md">
        <div className="mb-8 flex flex-col items-center gap-3 text-center">
          <Brand />
          <p className="max-w-xs text-sm text-muted-foreground">{t("tagline")}</p>
        </div>

        <Card className="rounded-2xl shadow-[0_1px_2px_rgb(17_24_39/0.04),0_12px_32px_-12px_rgb(17_24_39/0.18)] ring-ink/5 [--card-spacing:--spacing(6)] sm:[--card-spacing:--spacing(8)]">
          <CardHeader>
            {/* CardTitle bir div; sayfanın ana başlığı olduğu için <h1> kullanıyoruz */}
            <h1 data-slot="card-title" className="text-2xl font-semibold tracking-tight text-ink">
              {title}
            </h1>
            {description && (
              <CardDescription className="text-sm">{description}</CardDescription>
            )}
          </CardHeader>
          <CardContent>{children}</CardContent>
        </Card>

        <div className="mt-6 flex justify-center">
          <LocaleSwitcher />
        </div>
      </div>
    </main>
  );
}
