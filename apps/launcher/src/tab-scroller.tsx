import { t } from "@lingui/core/macro";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { reducedMotion } from "./motion";

/**
 * A row of tabs too wide for its window scrolls sideways: arrows at its ends, over a fade, show that there are more
 * tabs that way and scroll to them. The open tab (`open`, its key) is kept in sight. Mouse helpers only: the keys and
 * LB/RB move along the tabs themselves, so the arrows stay out of the focus order.
 */
export function TabScroller({ open, children }: { open: string; children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);
  const [ends, setEnds] = useState({ start: true, end: true });
  const row = () => box.current?.querySelector<HTMLElement>('[role="tablist"]') ?? null;

  useLayoutEffect(() => {
    const el = row();
    if (!el) return;
    const measure = () => {
      // A pixel's slack: a scaled window can leave the last position a fraction short.
      const start = el.scrollLeft <= 1;
      const end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 1;
      setEnds((was) => (was.start === start && was.end === end ? was : { start, end }));
    };
    measure();
    el.addEventListener("scroll", measure, { passive: true });
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(el);
    // Tabs come and go (a count, Settings once a port's file is read): the row's width changes with them.
    for (const tab of el.children) observer?.observe(tab);
    const added = typeof MutationObserver === "undefined" ? null : new MutationObserver(() => {
      for (const tab of el.children) observer?.observe(tab);
      measure();
    });
    added?.observe(el, { childList: true });
    return () => {
      el.removeEventListener("scroll", measure);
      observer?.disconnect();
      added?.disconnect();
    };
  }, []);

  // The open tab in sight, as LB/RB or a link moves to one off the end.
  useEffect(() => {
    const el = row();
    const tab = el?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
    if (!el || !tab || el.scrollWidth <= el.clientWidth) return;
    const room = arrowRoom(el);
    const left = tab.getBoundingClientRect().left - el.getBoundingClientRect().left + el.scrollLeft;
    const target = left < el.scrollLeft + room ? left - room : left + tab.offsetWidth > el.scrollLeft + el.clientWidth - room ? left + tab.offsetWidth - el.clientWidth + room : null;
    if (target !== null) el.scrollTo({ left: target, behavior: reducedMotion() ? "auto" : "smooth" });
  }, [open]);

  const page = (way: -1 | 1) => {
    const el = row();
    if (!el) return;
    el.scrollBy({ left: way * Math.max(120, el.clientWidth * 0.7), behavior: reducedMotion() ? "auto" : "smooth" });
  };

  return (
    <div ref={box} className="tab-scroller">
      {children}
      {!ends.start && (
        <button type="button" className="tab-scroll tab-scroll-back" tabIndex={-1} aria-label={t`Scroll the tabs back`} onClick={() => page(-1)}>
          <span className="tab-scroll-dot">
            <ChevronLeft size={18} aria-hidden="true" />
          </span>
        </button>
      )}
      {!ends.end && (
        <button type="button" className="tab-scroll tab-scroll-on" tabIndex={-1} aria-label={t`More tabs`} onClick={() => page(1)}>
          <span className="tab-scroll-dot">
            <ChevronRight size={18} aria-hidden="true" />
          </span>
        </button>
      )}
    </div>
  );
}

/** How far an arrow and its fade reach over the row, so a tab scrolled to isn't left under one. */
function arrowRoom(el: HTMLElement): number {
  const room = parseFloat(getComputedStyle(el.parentElement ?? el).getPropertyValue("--tab-scroll-room"));
  return Number.isFinite(room) ? room : 56;
}
