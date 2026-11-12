import { useTranslations } from "next-intl";
import { getTranslations } from "next-intl/server";
import { getProfile } from "@/lib/data/profile";

// "İyi günler, {ad}". Profil okuduğu için <Suspense> içinde; fallback olarak
// GreetingFallback (adsız selamlama) gösterilir.
export default async function Greeting() {
  const t = await getTranslations("Dashboard");
  const profile = await getProfile();
  // Sadece ilk adı kullan: "Ayşe Yılmaz" -> "Ayşe"
  const firstName = profile?.name?.split(/\s+/)[0];

  return (
    <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
      {firstName ? t("greeting", { name: firstName }) : t("greetingNoName")}
    </h1>
  );
}

export function GreetingFallback() {
  const t = useTranslations("Dashboard");
  return (
    <h1 className="text-3xl font-semibold tracking-tight text-foreground sm:text-4xl">
      {t("greetingNoName")}
    </h1>
  );
}
