import { ArrowRightIcon, BotIcon, FileCheck2Icon, LightbulbIcon } from "lucide-react";
import { useTranslations } from "next-intl";
import Brand from "@/components/Brand";
import LocaleSwitcher from "@/components/LocaleSwitcher";
import { buttonVariants } from "@/components/ui/button";
import { Link } from "@/i18n/navigation";
import { cn } from "@/lib/utils";

// "Nasıl çalışır" adımları: ikon + messages/*.json içindeki HomePage.steps.<key>
const STEPS = [
  { key: "describe", icon: LightbulbIcon },
  { key: "research", icon: BotIcon },
  { key: "report", icon: FileCheck2Icon },
] as const;

export default function HomePage() {
  const t = useTranslations("HomePage");

  return (
    <div className="flex flex-1 flex-col">
      {/* Üst çubuk */}
      <header className="mx-auto flex w-full max-w-6xl items-center justify-between gap-4 px-4 py-5 sm:px-6">
        <Brand />
        <div className="flex items-center gap-2 sm:gap-3">
          <LocaleSwitcher />
          <Link
            href="/login"
            className={cn(buttonVariants({ variant: "ghost" }), "hidden h-9 px-3 sm:inline-flex")}
          >
            {t("login")}
          </Link>
        </div>
      </header>

      <main className="flex-1">
        {/* Hero */}
        <section className="mx-auto max-w-6xl px-4 pt-12 pb-16 text-center sm:px-6 sm:pt-20 sm:pb-24">
          <p className="mb-5 inline-flex items-center gap-2 rounded-full border border-brand/20 bg-brand-soft/60 px-3 py-1 text-xs font-semibold text-brand">
            <span aria-hidden="true" className="size-1.5 rounded-full bg-brand" />
            {t("badge")}
          </p>
          <h1 className="mx-auto max-w-3xl text-4xl font-bold tracking-tight text-balance text-ink sm:text-5xl lg:text-6xl">
            {t("title")}
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-base leading-7 text-pretty text-muted-foreground sm:text-lg sm:leading-8">
            {t("description")}
          </p>
          <div className="mt-9 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
            <Link
              href="/signup"
              className={cn(
                buttonVariants({ size: "lg" }),
                "h-11 px-6 text-base font-semibold hover:bg-brand-hover",
              )}
            >
              {t("start")}
              <ArrowRightIcon data-icon="inline-end" />
            </Link>
            <Link
              href="/login"
              className={cn(
                buttonVariants({ variant: "outline", size: "lg" }),
                "h-11 bg-card px-6 text-base font-semibold",
              )}
            >
              {t("login")}
            </Link>
          </div>
        </section>

        {/* Nasıl çalışır */}
        <section aria-labelledby="how-it-works" className="bg-ink py-16 text-paper sm:py-20">
          <div className="mx-auto max-w-6xl px-4 sm:px-6">
            <h2
              id="how-it-works"
              className="text-center text-2xl font-bold tracking-tight sm:text-3xl"
            >
              {t("howItWorks")}
            </h2>
            <p className="mx-auto mt-3 max-w-xl text-center text-sm text-paper/70 sm:text-base">
              {t("howItWorksDescription")}
            </p>

            <ol className="mt-10 grid gap-4 sm:mt-12 md:grid-cols-3 md:gap-6">
              {STEPS.map(({ key, icon: Icon }, index) => (
                <li
                  key={key}
                  className="relative rounded-2xl bg-card p-6 text-card-foreground shadow-[0_12px_32px_-16px_rgb(0_0_0/0.5)] sm:p-7"
                >
                  <div className="flex items-center justify-between">
                    <span className="grid size-11 place-items-center rounded-xl bg-brand-soft text-brand">
                      <Icon className="size-5" aria-hidden="true" />
                    </span>
                    <span aria-hidden="true" className="text-3xl font-bold text-ink/10">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                  </div>
                  <h3 className="mt-5 text-lg font-semibold">
                    <span className="sr-only">{t("stepLabel", { number: index + 1 })} </span>
                    {t(`steps.${key}.title`)}
                  </h3>
                  <p className="mt-2 text-sm leading-6 text-muted-foreground">
                    {t(`steps.${key}.description`)}
                  </p>
                </li>
              ))}
            </ol>
          </div>
        </section>
      </main>

      <footer className="border-t border-border">
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-2 px-4 py-6 text-xs text-muted-foreground sm:flex-row sm:px-6">
          <span>{t("footer")}</span>
        </div>
      </footer>
    </div>
  );
}
