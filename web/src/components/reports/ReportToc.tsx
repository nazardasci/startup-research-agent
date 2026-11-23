"use client";

import { useEffect, useState, type MouseEvent } from "react";
import { useTranslations } from "next-intl";
import { ChevronDownIcon } from "lucide-react";
import { cn } from "@/lib/utils";

// İçindekiler: masaüstünde solda yapışkan liste, mobilde üstte açılır menü.
// Okunan bölüm IntersectionObserver ile vurgulanır. Bağlantılar normal çapa
// olduğu için JavaScript olmadan da çalışır; yumuşak kaydırma globals.css'te
// (prefers-reduced-motion açıksa kapalı).

export type TocItem = { id: string; label: string };

export default function ReportToc({ items }: { items: TocItem[] }) {
  const t = useTranslations("ReportPage");
  const [active, setActive] = useState(items[0]?.id ?? "");

  useEffect(() => {
    const visible = new Set<string>();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) visible.add(entry.target.id);
          else visible.delete(entry.target.id);
        }
        const current = items.find((item) => visible.has(item.id));
        if (current) setActive(current.id);
      },
      // Ekranın üst bandına giren bölüm "okunan" sayılır
      { rootMargin: "-12% 0px -70% 0px" },
    );
    for (const item of items) {
      const element = document.getElementById(item.id);
      if (element) observer.observe(element);
    }
    return () => observer.disconnect();
  }, [items]);

  const activeLabel = items.find((item) => item.id === active)?.label ?? t("toc");
  const closeMenu = (event: MouseEvent<HTMLAnchorElement>) => event.currentTarget.closest("details")?.removeAttribute("open");
  const links = (onNavigate?: (event: MouseEvent<HTMLAnchorElement>) => void) => (
    <ol className="flex flex-col border-l border-border text-sm">
      {items.map((item) => {
        const current = item.id === active;
        return (
          <li key={item.id}>
            <a
              href={`#${item.id}`}
              aria-current={current ? "location" : undefined}
              onClick={onNavigate}
              className={cn(
                "-ml-px block border-l-2 py-1.5 pl-3 leading-snug transition-colors motion-reduce:transition-none",
                current
                  ? "border-brand font-medium text-foreground"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {item.label}
            </a>
          </li>
        );
      })}
    </ol>
  );

  return (
    <nav
      aria-label={t("toc")}
      className="sticky top-0 z-20 -mx-5 mb-8 border-b border-border bg-background px-5 sm:-mx-10 sm:px-10 lg:top-6 lg:mx-0 lg:mb-0 lg:max-h-[calc(100dvh-3rem)] lg:self-start lg:overflow-y-auto lg:border-b-0 lg:bg-transparent lg:px-0 print:hidden"
    >
      <details className="group lg:hidden">
        <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-sm [&::-webkit-details-marker]:hidden">
          <span className="min-w-0 truncate">
            <span className="text-muted-foreground">{t("toc")}: </span>
            <span className="font-medium text-foreground">{activeLabel}</span>
          </span>
          <ChevronDownIcon className="size-4 shrink-0 text-muted-foreground group-open:rotate-180" aria-hidden="true" />
        </summary>
        <div className="max-h-[60dvh] overflow-y-auto pb-3">{links(closeMenu)}</div>
      </details>
      <div className="hidden lg:block">
        <p className="mb-2 text-sm font-medium text-muted-foreground">{t("toc")}</p>
        {links()}
      </div>
    </nav>
  );
}
