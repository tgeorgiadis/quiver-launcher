/**
 * Tooltips for anything with `data-tip`: a rounded box with its text, below it (above where there's no room), after the
 * pointer rests on it a moment or the keys or a controller move to it. One box for the page, on top of everything, so
 * a menu that scrolls doesn't cut it off. Gone as the pointer or focus leaves, or on a press or a scroll.
 */
import { t } from "@lingui/core/macro";
import { zoom } from "./zoom";

/** Icons a tooltip can start with (data-tip-icon), as lucide-react draws them. */
const ICONS: Record<string, string> = {
  play: '<polygon points="6 3 20 12 6 21 6 3"/>',
  install: '<path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" x2="12" y1="15" y2="3"/>',
  info: '<circle cx="12" cy="12" r="10"/><path d="M12 16v-4"/><path d="M12 8h.01"/>',
};
const icon = (name: string) => `<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;

/**
 * A library card under the pointer: its tooltip says what a click on it does, with its icon, as the grid's Click card
 * has it (view.ts's click-play, click-none): its app page, Play or Install, or nothing (no tooltip). Its buttons have their own.
 */
function cardTip(target: EventTarget | null) {
  if (!(target instanceof Element)) return;
  const open = target.closest<HTMLElement>(".library-grid .library-tile .card-open");
  if (!open) return;
  const grid = open.closest(".library-grid");
  const card = open.closest<HTMLElement>(".library-tile");
  const [tip, icon] =
    !grid || !card || grid.classList.contains("click-none") || card.closest("[data-ticking]")
      ? [undefined, undefined]
      : grid.classList.contains("click-play")
        ? card.dataset.installed === "true"
          ? [t({ message: "Play", comment: "Tooltip on a library card when a click on it plays the app" }), "play"]
          : [t({ message: "Install", comment: "Tooltip on a library card when a click on it installs the app" }), "install"]
        : [t({ message: "App page", comment: "Tooltip on a library card when a click on it opens the app's page" }), "info"];
  // Changed only where it's different: an attribute set again, even to the same, restyles more than the card.
  if (open.dataset.tip !== tip) tip === undefined ? delete open.dataset.tip : (open.dataset.tip = tip);
  if (open.dataset.tipIcon !== icon) icon === undefined ? delete open.dataset.tipIcon : (open.dataset.tipIcon = icon);
}

const DELAY = 450;
/** A mouse, its right button filled in: for a tooltip's right-click line. */
const MOUSE = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="2" width="14" height="20" rx="7"/><path d="M12 2v8H5"/><path d="M12 2.5a6.5 6.5 0 0 1 6.5 6.5v1H12z" fill="currentColor" stroke="none"/></svg>';
/** A mouse, its left button filled in: for a tooltip's click line. */
const MOUSE_LEFT = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="2" width="14" height="20" rx="7"/><path d="M12 2v8h7"/><path d="M12 2.5a6.5 6.5 0 0 0-6.5 6.5v1H12z" fill="currentColor" stroke="none"/></svg>';

export function startTooltips() {
  /**
   * The one box, made once with all its parts and kept on the page, hidden between tooltips: only its words change and
   * its parts show or hide. Putting a new box (with its icons) on the page each time made the browser restyle every
   * card that a :has() rule looks inside, as the pointer went from card to card (docs/ui-performance.md).
   */
  let box: HTMLDivElement | null = null;
  let parts: {
    icons: Record<string, SVGElement>;
    text: HTMLSpanElement;
    lines: { el: HTMLDivElement; mouse: SVGElement; left: SVGElement; key: HTMLSpanElement; does: HTMLSpanElement }[];
  } | null = null;
  const svg = (html: string) => {
    const holder = document.createElement("span");
    holder.innerHTML = html;
    return holder.firstElementChild as SVGElement;
  };
  const made = () => {
    if (box && parts) return { box, parts };
    box = Object.assign(document.createElement("div"), { className: "fluent-tooltip" });
    box.setAttribute("role", "tooltip");
    box.style.visibility = "hidden";
    const main = Object.assign(document.createElement("div"), { className: "tip-main" });
    const icons = Object.fromEntries(Object.keys(ICONS).map((name) => [name, svg(icon(name))]));
    const text = document.createElement("span");
    text.append("");
    main.append(...Object.values(icons), text);
    box.append(main);
    const lines = [0, 1].map(() => {
      const el = Object.assign(document.createElement("div"), { className: "tip-hint" });
      const mouse = svg(MOUSE);
      const left = svg(MOUSE_LEFT);
      const key = Object.assign(document.createElement("span"), { className: "tip-key" });
      const does = document.createElement("span");
      key.append("");
      does.append("");
      el.append(mouse, left, key, does);
      box?.append(el);
      return { el, mouse, left, key, does };
    });
    parts = { icons, text, lines };
    document.body.append(box);
    return { box, parts };
  };
  // Words changed in their own text, never a new one put in: anything put on the page has the browser look again at
  // every card a :has() rule looks inside.
  const say = (el: HTMLElement, words: string) => {
    const text = el.firstChild instanceof Text ? el.firstChild : el.appendChild(document.createTextNode(""));
    if (text.data !== words) text.data = words;
  };
  const shownIf = (el: Element, on: boolean) => {
    const display = on ? "" : "none";
    if ((el as HTMLElement).style.display !== display) (el as HTMLElement).style.display = display;
  };

  let timer = 0;
  let shown: Element | null = null;

  // On the page from the start, hidden: never put there as the pointer moves.
  made();

  const hide = () => {
    window.clearTimeout(timer);
    shown = null;
    if (box && box.style.visibility !== "hidden") box.style.visibility = "hidden";
  };

  const show = (el: HTMLElement) => {
    const text = el.dataset.tip;
    if (!text || !el.isConnected) return;
    const { box, parts } = made();
    say(parts.text, text);
    // An icon before its words (data-tip-icon): a card's Play, Install or App page.
    for (const [name, svg] of Object.entries(parts.icons)) shownIf(svg, el.dataset.tipIcon === name);
    // A line with a mouse, what to press and what it does (data-tip-key, data-tip-hint): Right-click, On / off. Its
    // mouse's left button filled in with data-tip-mouse="left"; a second line, right-click's, with data-tip-key2 and data-tip-hint2.
    const said = [
      el.dataset.tipKey && el.dataset.tipHint ? { left: el.dataset.tipMouse === "left", key: el.dataset.tipKey, does: el.dataset.tipHint } : null,
      el.dataset.tipKey2 && el.dataset.tipHint2 ? { left: false, key: el.dataset.tipKey2, does: el.dataset.tipHint2 } : null,
    ].filter((x) => x !== null);
    parts.lines.forEach((line, i) => {
      const it = said[i];
      shownIf(line.el, Boolean(it));
      if (!it) return;
      shownIf(line.mouse, !it.left);
      shownIf(line.left, it.left);
      say(line.key, it.key);
      say(line.does, it.does);
    });
    // Hidden, not taken off the page, between tooltips (visibility, not display): showing it restyles only itself.
    box.style.visibility = "";
    if (!matchMedia("(prefers-reduced-motion: reduce)").matches) box.animate([{ opacity: 0, transform: "translateY(3px)" }, { opacity: 1, transform: "none" }], { duration: 120, easing: "ease-out" });
    // The element's box is on the screen; the tooltip's place is in the page's pixels (zoom.ts).
    const z = zoom();
    const r = el.getBoundingClientRect();
    const [w, h] = [box.offsetWidth, box.offsetHeight];
    const [vw, vh] = [window.innerWidth / z, window.innerHeight / z];
    const below = r.bottom / z + 8;
    const top = below + h > vh - 8 ? r.top / z - h - 8 : below;
    const left = Math.max(8, Math.min(r.left / z + r.width / z / 2 - w / 2, vw - w - 8));
    box.style.left = `${left}px`;
    box.style.top = `${Math.max(8, top)}px`;
    shown = el;
  };

  const soon = (el: HTMLElement | null) => {
    // Onto nothing with a tooltip: one still waiting to show (the card's, the pointer gone onto its button) never does.
    if (el && el === shown) return;
    hide();
    if (el) timer = window.setTimeout(() => show(el), DELAY);
  };

  // On the library (and the menus that open over it), a plain title becomes one of these: its text moves to data-tip,
  // the browser's own square one no longer showing. What it named stays named, as its label where it had none.
  // The library showing: kept mounted under a page (App.tsx), it's hidden then, and that page's titles stay its own.
  const library = () => {
    const bar = document.querySelector("main .library-bar");
    return Boolean(bar && !bar.closest("[hidden]"));
  };
  const adopt = (target: EventTarget | null) => {
    if (!(target instanceof Element) || !library()) return;
    const el = target.closest<HTMLElement>("[title]");
    // Not a page over it, nor a field, whose title is a hint (a path…) rather than its name.
    if (!el || el.closest(".page-layer") || el.matches("input, select, textarea")) return;
    if (!(el.closest("main") || el.closest(".menu, [role='menu'], [role='dialog']"))) return;
    const text = el.getAttribute("title");
    el.removeAttribute("title");
    if (!text) return;
    el.dataset.tip = text;
    if (!el.hasAttribute("aria-label") && !el.textContent?.trim()) el.setAttribute("aria-label", text);
  };
  // A library card's buttons without a tooltip of their own (Play, Install…): what they say, as one.
  const named = (target: EventTarget | null) => {
    if (!(target instanceof Element)) return;
    const button = target.closest<HTMLElement>(".library-tile .tile-overlay button");
    // Named here before (data-tip-named): again, as its words change (Play, Installing…).
    if (!button || button.hasAttribute("title") || (button.dataset.tip && !button.dataset.tipNamed)) return;
    const text = button.getAttribute("aria-label") || button.innerText.replace(/\s+/g, " ").trim();
    if (text) Object.assign(button.dataset, { tip: text, tipNamed: "" });
  };
  const tipped = (target: EventTarget | null) => (adopt(target), named(target), target instanceof Element ? target.closest<HTMLElement>("[data-tip]") : null);
  document.addEventListener("pointerover", (e) => (cardTip(e.target), soon(tipped(e.target))), true);
  document.addEventListener("pointerout", (e) => {
    const to = tipped(e.relatedTarget);
    if (to !== tipped(e.target)) soon(to);
  }, true);
  document.addEventListener("focusin", (e) => soon(tipped(e.target)), true);
  document.addEventListener("focusout", () => hide(), true);
  document.addEventListener("pointerdown", hide, true);
  document.addEventListener("scroll", hide, true);
  window.addEventListener("blur", hide);
}
