import { Suspense } from "react";
import { useTranslations } from "next-intl";
import Greeting, { GreetingFallback } from "@/components/app/Greeting";
import RecentReports from "@/components/app/RecentReports";
import OrgIdeaFlow from "@/components/ideas/OrgIdeaFlow";
import Loading from "@/components/Loading";

// Ana panel: selamlama, fikir akışı (metin -> sorular -> tanım -> tarama), son raporlar
export default function DashboardPage() {
  const t = useTranslations("Dashboard");

  return (
    <div className="flex flex-col gap-12">
      <section className="flex flex-col gap-6">
        <div>
          <Suspense fallback={<GreetingFallback />}>
            <Greeting />
          </Suspense>
          <p className="mt-2 text-muted-foreground">{t("intro")}</p>
        </div>
        <Suspense fallback={<Loading />}>
          <OrgIdeaFlow />
        </Suspense>
      </section>

      <section aria-labelledby="recent-reports">
        <h2 id="recent-reports" className="mb-4 text-xl font-semibold text-foreground">
          {t("recent.title")}
        </h2>
        <Suspense fallback={<Loading />}>
          <RecentReports />
        </Suspense>
      </section>
    </div>
  );
}
