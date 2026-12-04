/**
 * A library group on one row (Group by's Single row groups): its cards slide sideways, cut at the edges where there
 * are more, which fade out there (app.css), and a big arrow at each end slides it along 3 or 4 cards at a time.
 */
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { t } from "@lingui/core/macro";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { tick } from "./ui-sound";

/** `bottom`: the Single row layout's, sat at the bottom of the window, however little there is above it. */
export function GroupRow({ children, bottom }: { children: ReactNode; bottom?: boolean }) {
  const box = useRef<HTMLDivElement>(null);
  // At the bottom: as much room above it as leaves its bottom 24px off the bottom of what scrolls the page, none
  // where there's more than fits; again as the window, or what's above it, changes size.
  useLayoutEffect(() => {
    const row = box.current;
    if (!bottom || !row) return;
    let scroller: HTMLElement | null = row.parentElement;
    while (scroller && !/auto|scroll/.test(getComputedStyle(scroller).overflowY)) scroller = scroller.parentElement;
    const page = scroller ?? document.documentElement;
    let frame = 0;
    const place = () => {
      frame = 0;
      const now = parseFloat(row.style.marginTop) || 0;
      const end = row.getBoundingClientRect().bottom - page.getBoundingClientRect().top + page.scrollTop;
      const room = Math.max(0, now + page.clientHeight - 24 - end);
      if (Math.abs(room - now) > 0.5) row.style.marginTop = `${room}px`;
    };
    const later = () => {
      if (!frame) frame = requestAnimationFrame(place);
    };
    place();
    const resized = new ResizeObserver(later);
    resized.observe(page);
    for (const el of page.children) resized.observe(el);
    return () => {
      cancelAnimationFrame(frame);
      resized.disconnect();
      row.style.marginTop = "";
    };
  }, [bottom]);
  // The card that's grown (app.css): the one the pointer's over, still it across the gap to the next, so moving along the
  // row goes from card to card; none only once the pointer's above or below the cards, or off the row.
  useLayoutEffect(() => {
    const scroller = grid();
    if (!bottom || !scroller) return;
    // As tall as a grown card, whichever grows: the row's height never changes as they grow and shrink, so nothing else
    // on the page moves. Twice a card's size, or as much as the window has room for below what's above the row, so a
    // grown card is never cut off at its bottom. Again when the window (and so the cards) changes size.
    let page: HTMLElement | null = box.current?.parentElement ?? null;
    while (page && !/auto|scroll/.test(getComputedStyle(page).overflowY)) page = page.parentElement;
    const view = page ?? document.documentElement;
    let last = "";
    const fit = () => {
      const row = box.current;
      const rest = [...scroller.children].filter((el): el is HTMLElement => el.matches(".entry-card:not([data-grown]), .library-split:not([data-grown])"));
      const tall = rest.length ? Math.min(...rest.map((c) => c.offsetHeight)) : 0;
      const size = `${scroller.clientWidth}x${view.clientHeight}x${tall}`;
      if (!row || !tall || size === last) return;
      last = size;
      const top = row.getBoundingClientRect().top - view.getBoundingClientRect().top + view.scrollTop - (parseFloat(row.style.marginTop) || 0);
      const grow = Math.max(1, Math.min(2, (view.clientHeight - 24 - top) / tall));
      scroller.style.setProperty("--grow", String(grow));
      scroller.style.height = `${Math.ceil(tall * grow) + 24}px`;
    };
    fit();
    const sized = new ResizeObserver(fit);
    sized.observe(scroller);
    sized.observe(view);
    let grown: HTMLElement | null = null;
    // A tick as a card's picked, by the pointer or a controller's (or the keys') focus: once for each, not again for the
    // same one till another's been picked or none.
    let ticked: HTMLElement | null = null;
    const picked = (card: HTMLElement | null) => {
      if (card && card !== ticked) tick();
      ticked = card;
    };
    const focused = (e: FocusEvent) => {
      const card = (e.target as Element | null)?.closest<HTMLElement>(".entry-card, .library-split");
      if (card && card.parentElement === scroller) picked(card);
    };
    scroller.addEventListener("focusin", focused);
    const grow = (card: HTMLElement | null) => {
      if (card === grown) return;
      picked(card);
      grown?.removeAttribute("data-grown");
      card?.setAttribute("data-grown", "");
      grown = card;
    };
    const moved = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      const cards = [...scroller.children].filter((el): el is HTMLElement => el.matches(".entry-card, .library-split"));
      const top = Math.min(...cards.map((c) => c.getBoundingClientRect().top));
      const end = Math.max(...cards.map((c) => c.getBoundingClientRect().bottom));
      if (e.clientY < top || e.clientY > end) return grow(null);
      const over = cards.find((c) => {
        const r = c.getBoundingClientRect();
        return e.clientX >= r.left && e.clientX <= r.right;
      });
      if (over) grow(over);
    };
    const left = () => grow(null);
    scroller.addEventListener("pointermove", moved, { passive: true });
    scroller.addEventListener("pointerleave", left);
    return () => {
      scroller.removeEventListener("pointermove", moved);
      scroller.removeEventListener("pointerleave", left);
      scroller.removeEventListener("focusin", focused);
      sized.disconnect();
      scroller.style.height = "";
      scroller.style.removeProperty("--grow");
      grow(null);
    };
  }, [bottom]);
  const grid = () => box.current?.querySelector<HTMLElement>(":scope > .library-grid") ?? null;
  // Whether there are more cards past each end: set on the box itself as it scrolls, not in React's state.
  useLayoutEffect(() => {
    const row = box.current;
    const scroller = grid();
    if (!row || !scroller) return;
    let frame = 0;
    const mark = () => {
      frame = 0;
      const left = scroller.scrollLeft > 2;
      const right = scroller.scrollLeft + scroller.clientWidth < scroller.scrollWidth - 2;
      if (row.hasAttribute("data-more-left") !== left) row.toggleAttribute("data-more-left", left);
      if (row.hasAttribute("data-more-right") !== right) row.toggleAttribute("data-more-right", right);
    };
    const later = () => {
      if (!frame) frame = requestAnimationFrame(mark);
    };
    mark();
    scroller.addEventListener("scroll", later, { passive: true });
    const resized = new ResizeObserver(later);
    resized.observe(scroller);
    // Cards come and go (a search, a filter): the ends again.
    const changed = new MutationObserver(later);
    changed.observe(scroller, { childList: true });
    return () => {
      cancelAnimationFrame(frame);
      scroller.removeEventListener("scroll", later);
      resized.disconnect();
      changed.disconnect();
    };
  }, []);
  // 3 cards at a time, 4 where 5 or more show at once.
  const slide = (way: 1 | -1) => {
    const scroller = grid();
    const card = scroller?.querySelector<HTMLElement>(":scope > .entry-card");
    if (!scroller || !card) return;
    const step = card.offsetWidth + (parseFloat(getComputedStyle(scroller).columnGap) || 0);
    const shown = Math.floor(scroller.clientWidth / step);
    scroller.scrollBy({ left: way * step * (shown >= 5 ? 4 : 3), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  };
  return (
    <div ref={box} className={`group-row${bottom ? " bottom-row" : ""}`}>
      {children}
      <button type="button" className="group-arrow back" tabIndex={-1} aria-label={t({ message: "Previous", comment: "A library group on one row: the big arrow at its left end, sliding it back" })} onClick={() => slide(-1)}>
        <ChevronLeft size={22} aria-hidden="true" />
      </button>
      <button type="button" className="group-arrow on" tabIndex={-1} aria-label={t({ message: "Next", comment: "A library group on one row: the big arrow at its right end, sliding it on" })} onClick={() => slide(1)}>
        <ChevronRight size={22} aria-hidden="true" />
      </button>
    </div>
  );
}
