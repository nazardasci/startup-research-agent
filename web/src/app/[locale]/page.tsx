import { useTranslations } from "next-intl";
import Brand from "@/components/Brand";
import IdeaBrain from "@/components/IdeaBrain";
import LocaleSwitcher from "@/components/LocaleSwitcher";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

// "Nasıl çalışır" adımları (metinler: HomePage.steps.<key>)
const STEPS = ["describe", "research", "report"] as const;

export default function HomePage() {
  const t = useTranslations("HomePage");

  return (
    <div className="flex flex-1 flex-col">
      <header className="border-b border-border">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-5 py-4 sm:px-8">
          <Brand />
          <div className="flex items-center gap-4">
            <LocaleSwitcher />
            <Link
              href="/login"
              className="hidden rounded-sm text-sm font-medium text-brand underline decoration-brand/40 underline-offset-4 hover:text-brand-hover sm:inline"
            >
              {t("login")}
            </Link>
          </div>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero: solda başlık, sağda "fikir beyni" görseli (mobilde altta, küçük) */}
        <section className="mx-auto grid max-w-6xl items-center gap-12 px-5 py-14 sm:px-8 sm:py-20 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)] lg:gap-16 lg:py-24">
          <div>
            <h1 className="text-4xl leading-[1.1] font-semibold tracking-tight text-balance text-foreground sm:text-5xl lg:text-6xl">
              {t("title")}
            </h1>
            <p className="mt-6 max-w-xl text-lg leading-8 text-pretty text-muted-foreground">
              {t("description")}
            </p>
            <div className="mt-8 flex flex-col gap-3 sm:flex-row">
              <Link
                href="/signup"
                className={cn(buttonVariants({ size: "lg" }), "h-11 px-6 text-base")}
              >
                {t("start")}
              </Link>
              <Link
                href="/login"
                className={cn(
                  buttonVariants({ variant: "outline", size: "lg" }),
                  "h-11 bg-card px-6 text-base",
                )}
              >
                {t("login")}
              </Link>
            </div>
          </div>

          <IdeaBrain className="mx-auto max-w-sm sm:max-w-md lg:max-w-none" />
        </section>

        {/* Nasıl çalışır: çizgiyle ayrılmış 3 adım */}
        <section aria-labelledby="how-it-works" className="border-t border-border bg-card">
          <div className="mx-auto max-w-6xl px-5 py-14 sm:px-8 sm:py-20">
            <h2 id="how-it-works" className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              {t("howItWorks")}
            </h2>

            <ol className="mt-10 grid divide-y divide-border border-y border-border md:grid-cols-3 md:divide-x md:divide-y-0">
              {STEPS.map((key, index) => (
                <li key={key} className="py-8 md:px-8 md:first:pl-0 md:last:pr-0">
                  <p className="font-heading text-sm text-muted-foreground">
                    {t("stepLabel", { number: index + 1 })}
                  </p>
                  <h3 className="mt-2 text-xl font-semibold text-foreground">{t(`steps.${key}.title`)}</h3>
                  <p className="mt-3 leading-7 text-muted-foreground">{t(`steps.${key}.description`)}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto max-w-6xl px-5 py-6 text-sm text-muted-foreground sm:px-8">{t("footer")}</div>
      </footer>
    </div>
  );
}
