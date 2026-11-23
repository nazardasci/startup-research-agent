"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { ArrowUpIcon } from "lucide-react";

// Raporun tarayıcı davranışları (rapor gövdesi sunucuda kalır):
//   - [sN] çipi: üzerine gelince ya da odaklanınca tek bir açılır kutu (kaynak
//     başlığı + alan adı). position: fixed; tablo kaydırma alanında kırpılmaz.
//     Esc ile kapanır, imleç kutunun üstüne geçebilir (WCAG 1.4.13).
//   - Tıklayınca kaynakçadaki satıra gidilir (normal çapa), satır kısa süre vurgulanır.
//   - "Başa dön" düğmesi.

export type CitationSource = { id: string; title: string; host: string };

type Tip = { source: CitationSource; left: number; top: number; above: boolean };

const TIP_WIDTH = 288;
const GUTTER = 12;
const HIDE_DELAY_MS = 120;
const FLASH_MS = 2000;
const TOP_BUTTON_AFTER_PX = 800;
const TIP_ID = "citation-tip";

const chipOf = (target: EventTarget | null) =>
  target instanceof Element ? target.closest<HTMLAnchorElement>("a[data-cite]") : null;

export default function ReportInteractions({ sources }: { sources: CitationSource[] }) {
  const t = useTranslations("ReportPage");
  const [tip, setTip] = useState<Tip | null>(null);
  const [showTop, setShowTop] = useState(false);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(() => {
    const byId = new Map(sources.map((s) => [s.id, s]));
    let chip: HTMLAnchorElement | null = null;
    let flashed: HTMLElement | null = null;
    let flashTimer: ReturnType<typeof setTimeout> | undefined;

    const hide = () => {
      clearTimeout(hideTimer.current);
      chip?.removeAttribute("aria-describedby");
      chip = null;
      setTip(null);
    };
    const hideSoon = () => {
      clearTimeout(hideTimer.current);
      hideTimer.current = setTimeout(hide, HIDE_DELAY_MS);
    };
    const show = (element: HTMLAnchorElement) => {
      clearTimeout(hideTimer.current);
      const source = byId.get(element.dataset.cite ?? "");
      if (!source) return;
      if (chip && chip !== element) chip.removeAttribute("aria-describedby");
      chip = element;
      element.setAttribute("aria-describedby", TIP_ID);
      const rect = element.getBoundingClientRect();
      const maxLeft = window.innerWidth - Math.min(TIP_WIDTH, window.innerWidth - GUTTER * 2) - GUTTER;
      const above = rect.bottom + 110 > window.innerHeight;
      setTip({
        source,
        left: Math.max(GUTTER, Math.min(rect.left, maxLeft)),
        top: above ? window.innerHeight - rect.top + 6 : rect.bottom + 6,
        above,
      });
    };

    const onOver = (event: PointerEvent) => {
      if (event.pointerType === "touch") return;
      const element = chipOf(event.target);
      if (element) show(element);
    };
    const onOut = (event: PointerEvent) => {
      if (chipOf(event.target)) hideSoon();
    };
    const onFocusIn = (event: FocusEvent) => {
      const element = chipOf(event.target);
      if (element?.matches(":focus-visible")) show(element);
    };
    const onFocusOut = (event: FocusEvent) => {
      if (chipOf(event.target)) hide();
    };
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") hide();
    };
    const onClick = (event: MouseEvent) => {
      const element = chipOf(event.target);
      if (!element) return;
      hide();
      const row = document.getElementById(`src-${element.dataset.cite}`);
      if (!row) return;
      clearTimeout(flashTimer);
      flashed?.classList.remove("source-flash");
      void row.offsetWidth; // aynı satıra tekrar gelince vurgu yeniden başlasın
      row.classList.add("source-flash");
      row.focus({ preventScroll: true });
      flashed = row;
      flashTimer = setTimeout(() => row.classList.remove("source-flash"), FLASH_MS);
    };
    const onScroll = () => {
      setShowTop(window.scrollY > TOP_BUTTON_AFTER_PX);
      if (chip) hide();
    };

    document.addEventListener("pointerover", onOver);
    document.addEventListener("pointerout", onOut);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);
    document.addEventListener("keydown", onKey);
    document.addEventListener("click", onClick);
    window.addEventListener("scroll", onScroll, { passive: true, capture: true });
    return () => {
      clearTimeout(hideTimer.current);
      clearTimeout(flashTimer);
      document.removeEventListener("pointerover", onOver);
      document.removeEventListener("pointerout", onOut);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
      document.removeEventListener("keydown", onKey);
      document.removeEventListener("click", onClick);
      window.removeEventListener("scroll", onScroll, { capture: true });
    };
  }, [sources]);

  function toTop() {
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    window.scrollTo({ top: 0, behavior: reduced ? "auto" : "smooth" });
    document.getElementById("report-heading")?.focus({ preventScroll: true });
  }

  return (
    <>
      <div
        id={TIP_ID}
        role="tooltip"
        hidden={!tip}
        onPointerEnter={() => clearTimeout(hideTimer.current)}
        onPointerLeave={() => {
          hideTimer.current = setTimeout(() => setTip(null), HIDE_DELAY_MS);
        }}
        style={
          tip
            ? { left: tip.left, width: `min(${TIP_WIDTH}px, calc(100vw - ${GUTTER * 2}px))`, ...(tip.above ? { bottom: tip.top } : { top: tip.top }) }
            : undefined
        }
        className="fixed z-50 rounded-lg bg-surface-2 px-3 py-2 text-sm ring-1 ring-input print:hidden"
      >
        {tip && (
          <>
            <span className="line-clamp-2 font-medium text-foreground">{tip.source.title}</span>
            <span className="mt-0.5 block truncate text-xs text-muted-foreground">{tip.source.host}</span>
          </>
        )}
      </div>
      {showTop && (
        <button
          type="button"
          onClick={toTop}
          className="fixed right-4 bottom-4 z-30 inline-flex h-10 items-center gap-1.5 rounded-lg bg-surface-2 px-3 text-sm font-medium text-foreground ring-1 ring-input hover:bg-card sm:right-6 sm:bottom-6 print:hidden"
        >
          <ArrowUpIcon className="size-4" aria-hidden="true" />
          {t("backToTop")}
        </button>
      )}
    </>
  );
}
