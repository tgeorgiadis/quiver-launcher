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
  delete open.dataset.tip;
  delete open.dataset.tipIcon;
  if (!grid || !card || grid.classList.contains("click-none") || card.closest("[data-ticking]")) return;
  if (grid.classList.contains("click-play")) {
    const installed = card.dataset.installed === "true";
    open.dataset.tip = installed ? t({ message: "Play", comment: "Tooltip on a library card when a click on it plays the app" }) : t({ message: "Install", comment: "Tooltip on a library card when a click on it installs the app" });
    open.dataset.tipIcon = installed ? "play" : "install";
  } else {
    open.dataset.tip = t({ message: "App page", comment: "Tooltip on a library card when a click on it opens the app's page" });
    open.dataset.tipIcon = "info";
  }
}

const DELAY = 450;
/** A mouse, its right button filled in: for a tooltip's right-click line. */
const MOUSE = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="2" width="14" height="20" rx="7"/><path d="M12 2v8H5"/><path d="M12 2.5a6.5 6.5 0 0 1 6.5 6.5v1H12z" fill="currentColor" stroke="none"/></svg>';
/** A mouse, its left button filled in: for a tooltip's click line. */
const MOUSE_LEFT = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="2" width="14" height="20" rx="7"/><path d="M12 2v8h7"/><path d="M12 2.5a6.5 6.5 0 0 0-6.5 6.5v1H12z" fill="currentColor" stroke="none"/></svg>';

export function startTooltips() {
  let box: HTMLDivElement | null = null;
  let timer = 0;
  let shown: Element | null = null;

  const hide = () => {
    window.clearTimeout(timer);
    shown = null;
    box?.remove();
    box = null;
  };

  const show = (el: HTMLElement) => {
    const text = el.dataset.tip;
    if (!text || !el.isConnected) return;
    box ??= Object.assign(document.createElement("div"), { className: "fluent-tooltip" });
    box.setAttribute("role", "tooltip");
    box.textContent = text;
    // An icon before its words (data-tip-icon): a card's Play, Install or App page.
    if (el.dataset.tipIcon && ICONS[el.dataset.tipIcon]) {
      const main = Object.assign(document.createElement("div"), { className: "tip-main" });
      main.innerHTML = icon(el.dataset.tipIcon);
      main.append(Object.assign(document.createElement("span"), { textContent: text }));
      box.replaceChildren(main);
    }
    // A second line with a mouse, what to press and what it does (data-tip-key, data-tip-hint): Right-click, On / off.
    // Its mouse's left button filled in with data-tip-mouse="left"; a third line, right-click's, with data-tip-key2 and data-tip-hint2.
    const line = (mouse: string, keyText: string, hintText: string) => {
      const hint = document.createElement("div");
      hint.className = "tip-hint";
      hint.innerHTML = mouse;
      const key = Object.assign(document.createElement("span"), { className: "tip-key", textContent: keyText });
      const does = Object.assign(document.createElement("span"), { textContent: hintText });
      hint.append(key, does);
      box?.append(hint);
    };
    if (el.dataset.tipKey && el.dataset.tipHint) line(el.dataset.tipMouse === "left" ? MOUSE_LEFT : MOUSE, el.dataset.tipKey, el.dataset.tipHint);
    if (el.dataset.tipKey2 && el.dataset.tipHint2) line(MOUSE, el.dataset.tipKey2, el.dataset.tipHint2);
    document.body.append(box);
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
    const text = button.getAttribute("aria-label") || button.innerText.replace(/s+/g, " ").trim();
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
