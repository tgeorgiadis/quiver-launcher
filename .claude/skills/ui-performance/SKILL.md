---
name: ui-performance
description: Use before changing the launcher's CSS (app.css, catalog.css), card or library components, spatial.ts, or anything that runs as the focus or pointer moves; and when navigation, hover or scrolling feels slow or stutters. Keeps a UI change from making the webview restyle or re-render the whole page.
---

# Keeping the launcher's screens fast

Read `docs/ui-performance.md` first. It has the rules, why each exists, and how to measure. The short version:

1. No `:hover`, `:focus`, `:focus-visible`, `:focus-within` or `:active` inside `:has()`. Use `[data-focus]` /
   `[data-focus="keys"]` (set by `markCard` in `apps/launcher/src/spatial.ts`).
2. A selector with a `:has()` before its last part ends on a class, id or tag, never a bare `:first-child`, `*`,
   `:not(…)` or attribute.
3. The same for a selector that starts from a flag on the root (`:root[data-navigating] …`).
4. Don't name a class or attribute inside `:has()` that is toggled often or widely (`.active`, `[hidden]`).
5. Fast-changing values don't go in React state the whole app reads; nothing builds a new object when nothing changed.

## After any change to a screen's CSS or to what runs on each step

```sh
pnpm --filter @quiver/launcher test css-performance
PERF_PRINT=1 pnpm --filter @quiver/e2e perf
```

In a cloud session add `QUIVER_CHROMIUM=/opt/pw-browsers/chromium` to the second. Put its printed counts in the pull
request. A step or a hover should restyle tens of elements. If a count jumped, find the selector (the doc's "Trying a
change"); don't raise a budget in `e2e/perf.test.js` or add to `KNOWN_STATE_IN_HAS`.

## When something feels slow

Count before guessing: run the perf test with `PERF_PRINT=1` on the slow commit and on the last good one. A restyle
count in the thousands is a selector (rules 1 to 4). Counts that are fine with slow steps point at script or React:
record a Performance profile in the launcher's DevTools with a large library and look at what runs per key press.
