/**
 * Every multi-choice toggle (.segmented): its chosen tile's white box glides to the newly chosen one, left or right,
 * instead of jumping. The box is the toggle's ::before (app.css), placed by --seg-x/-y/-w/-h on the toggle, which this
 * keeps on the chosen button as it changes, or as the toggle changes size. It glides only when the choice changes
 * (data-glide-ready, for that move alone): never as a toggle first shows, or as it or its menu opens or grows.
 */
export function startSegmented() {
  const sized = new WeakSet<Element>();
  const settle = new WeakMap<Element, number>();
  const resize = new ResizeObserver((entries) => entries.forEach((e) => place(e.target as HTMLElement)));

  const place = (seg: HTMLElement) => {
    const on = seg.querySelector<HTMLElement>(':scope > button[aria-pressed="true"]');
    if (!on) {
      delete seg.dataset.glide;
      return;
    }
    seg.style.setProperty("--seg-x", `${on.offsetLeft}px`);
    seg.style.setProperty("--seg-y", `${on.offsetTop}px`);
    seg.style.setProperty("--seg-w", `${on.offsetWidth}px`);
    seg.style.setProperty("--seg-h", `${on.offsetHeight}px`);
    seg.dataset.glide = "";
    if (!sized.has(seg)) {
      sized.add(seg);
      resize.observe(seg);
    }
  };

  const all = (root: ParentNode) => root.querySelectorAll<HTMLElement>(".segmented").forEach(place);
  new MutationObserver((changes) => {
    const touched = new Set<HTMLElement>();
    for (const c of changes) {
      if (c.type === "attributes") {
        const seg = (c.target as Element).closest<HTMLElement>(".segmented");
        if (seg) {
          touched.add(seg);
          // Another tile chosen: this move glides, then the box stays put again.
          if (seg.dataset.glide !== undefined) {
            seg.dataset.glideReady = "";
            clearTimeout(settle.get(seg));
            settle.set(seg, window.setTimeout(() => delete seg.dataset.glideReady, 300));
          }
        }
      } else
        for (const n of c.addedNodes)
          if (n instanceof Element) {
            if (n.matches(".segmented")) touched.add(n as HTMLElement);
            n.querySelectorAll<HTMLElement>(".segmented").forEach((s) => touched.add(s));
            const seg = n.parentElement?.closest<HTMLElement>(".segmented");
            if (seg) touched.add(seg);
          }
    }
    touched.forEach(place);
  }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["aria-pressed"] });
  all(document);
}
