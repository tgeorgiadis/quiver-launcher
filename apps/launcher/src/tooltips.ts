/**
 * Tooltips for anything with `data-tip`: a rounded box with its text, below it (above where there's no room), after the
 * pointer rests on it a moment or the keys or a controller move to it. One box for the page, on top of everything, so
 * a menu that scrolls doesn't cut it off. Gone as the pointer or focus leaves, or on a press or a scroll.
 */
import { zoom } from "./zoom";

const DELAY = 450;
/** A mouse, its right button filled in: for a tooltip's right-click line. */
const MOUSE = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="2" width="14" height="20" rx="7"/><path d="M12 2v8H5"/><path d="M12 2.5a6.5 6.5 0 0 1 6.5 6.5v1H12z" fill="currentColor" stroke="none"/></svg>';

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
    // A second line with a mouse, what to press and what it does (data-tip-key, data-tip-hint): Right-click, On / off.
    if (el.dataset.tipKey && el.dataset.tipHint) {
      const hint = document.createElement("div");
      hint.className = "tip-hint";
      hint.innerHTML = MOUSE;
      const key = Object.assign(document.createElement("span"), { className: "tip-key", textContent: el.dataset.tipKey });
      const does = Object.assign(document.createElement("span"), { textContent: el.dataset.tipHint });
      hint.append(key, does);
      box.append(hint);
    }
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
    if (el === shown) return;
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
  const tipped = (target: EventTarget | null) => (adopt(target), target instanceof Element ? target.closest<HTMLElement>("[data-tip]") : null);
  document.addEventListener("pointerover", (e) => soon(tipped(e.target)), true);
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
