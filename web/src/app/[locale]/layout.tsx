import type { Metadata } from "next";
import { Figtree, Sora } from "next/font/google";
import { notFound } from "next/navigation";
import { locale as rootLocale } from "next/root-params";
import { hasLocale, NextIntlClientProvider } from "next-intl";
import { getTranslations } from "next-intl/server";
import { routing } from "@/i18n/routing";
import "../globals.css";

// "latin-ext": ç, ğ, ı, İ, ö, ş, ü gibi Türkçe karakterler için
// Metinler: Figtree 400-500
const figtree = Figtree({
  variable: "--font-figtree",
  subsets: ["latin", "latin-ext"],
  weight: ["400", "500"],
  display: "swap",
});

// Başlıklar: Sora 600-700
const sora = Sora({
  variable: "--font-sora",
  subsets: ["latin", "latin-ext"],
  weight: ["600", "700"],
  display: "swap",
});

// cacheComponents açıkken her dil için en az bir değer gerekli
export function generateStaticParams() {
  return routing.locales.map((locale) => ({ locale }));
}

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("Metadata");
  return {
    title: t("title"),
    description: t("description"),
    // Sitenin kendi TR/EN desteği var; Chrome sayfayı otomatik çevirmesin
    // (çeviri <html>'in lang/class özelliklerini değiştirip uyumsuzluk yaratıyor)
    other: { google: "notranslate" },
  };
}

export default async function LocaleLayout({
  children,
}: LayoutProps<"/[locale]">) {
  // lang her zaman URL'deki dilden gelir (/tr veya /en); başka değer 404.
  // TR/EN geçişi kök parametreyi değiştirdiği için sayfa yeniden yüklenir
  // ve <html lang> sunucudan yeni değerle gelir.
  const locale = await rootLocale();
  if (!hasLocale(routing.locales, locale)) notFound();

  return (
    // "dark": shadcn bileşenlerinin koyu tema ayarları da devreye girsin.
    // translate="no": tarayıcı çevirisi kapalı. suppressHydrationWarning sadece
    // <html>'de: eklentilerin bu etikete eklediği özellikler hata vermesin.
    <html
      lang={locale}
      translate="no"
      suppressHydrationWarning
      className={`dark ${figtree.variable} ${sora.variable} h-full`}
    >
      <body className="flex min-h-full flex-col">
        <NextIntlClientProvider>{children}</NextIntlClientProvider>
      </body>
    </html>
  );
}
