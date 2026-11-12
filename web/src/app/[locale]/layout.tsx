import type { Metadata } from "next";
import { Figtree, Sora } from "next/font/google";
import { locale } from "next/root-params";
import { NextIntlClientProvider } from "next-intl";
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
  };
}

export default async function LocaleLayout({
  children,
}: LayoutProps<"/[locale]">) {
  return (
    // "dark": shadcn bileşenlerinin koyu tema ayarları da devreye girsin
    <html lang={await locale()} className={`dark ${figtree.variable} ${sora.variable} h-full`}>
      <body className="flex min-h-full flex-col">
        <NextIntlClientProvider>{children}</NextIntlClientProvider>
      </body>
    </html>
  );
}
