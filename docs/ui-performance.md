# Keeping the launcher's screens fast

A library of a few hundred apps is about 15,000 to 25,000 elements. Moving through it with a controller, the keys or
the mouse stays smooth only while each step touches a few of them. Four times now a change to how something looks has
made each step touch all of them, and a step went from a few thousandths of a second to a tenth or more. None of
those changes looked slow in a small test library.

This page says what to avoid, why, and how to check. Two tests enforce most of it:

| Check | What it does | Run it |
| --- | --- | --- |
| `apps/launcher/src/css-performance.test.ts` | Reads the stylesheets and fails on the selector shapes under "Rules for stylesheets". | `pnpm test` |
| `e2e/perf.test.js` | Opens a library of 300 apps in Chromium and counts how many elements each step, hover and page change restyles. | `pnpm --filter @quiver/e2e perf` |

Both run in CI. If one fails on your change, the change is what this page is about: fix the selector, don't raise the
budget or add to a list of exceptions.

## Why a selector can restyle the whole page

When something on the page changes (the focus moves, a class is added, an element comes or goes), the webview works
out which elements could look different and restyles only those. It does that from the selectors: a rule ending on
`.card-cover` can only change elements with that class. Some selectors leave it unable to tell, and it falls back to
restyling everything under some ancestor. In the launcher that ancestor is usually `.shell`, `main` or `body`, so
"everything under it" is the page.

Windows' webview (WebView2) is Chromium. Linux's and the Steam Deck's (WebKitGTK) is WebKit, which is slower at this
and has its own cases (see `:focus-within` below).

## Rules for stylesheets

### 1. No `:hover`, `:focus`, `:focus-visible`, `:focus-within` or `:active` inside `:has()`

```css
/* No: every step of the d-pad restyles the page. */
.library-tile:not(:has(:focus-visible)) { … }
.continue:has(:focus-visible) .continue-action { … }

/* Yes: spatial.ts marks the card or banner the focus is in. */
.library-tile:not([data-focus="keys"]) { … }
.continue[data-focus="keys"] .continue-action { … }
```

When the focus or the pointer moves, the webview looks again at every ancestor of it that has a `:has()` rule of its
own. `.shell`, `main` and `body` all do, so they're looked at on every step, whatever your rule was about.

What to use in its place:

- `[data-focus]` on a card (`.entry-card`) or the library's banner (`.continue`): the focus is somewhere in it.
- `[data-focus="keys"]`: the same, and the focus shows its ring (a controller or the keys moved it, not a click).
  `markCard` in `apps/launcher/src/spatial.ts` sets both. To mark another kind of container, add it there.
- `:focus-within` on the element itself, when the rule ends on that element (`.pill:focus-within { … }`).
- A sibling selector from the thing with the state (`select.active + svg`).

### 2. After a `:has()`, end the selector on a class, an id or a tag

```css
/* No: any element added anywhere restyles the page. */
.entry-card:has([data-state="missing"]) .card-cover > :first-child { … }

/* Yes */
.entry-card:has([data-state="missing"]) .card-cover > :is(.artwork, .box-fallback, .card-art):first-child { … }
```

The webview keeps one list, for all rules of the shape `X:has(…) Y`, of what to restyle when a `:has()` might match
anew. A `Y` it can't look up by name (`:first-child`, `*`, `:not(.x)`, `[data-x]` alone) puts every element on that
list, for every such rule in the stylesheet at once. One bad rule makes every `:has()` in the launcher expensive.

A `:has()` on the element the rule styles (`.row:has(> .on) { … }`) doesn't have this problem.

### 3. After a flag on the page's root, end the selector on a class, an id or a tag

```css
/* No: taking up the mouse after the keys restyles every element. */
:root:not([data-navigating]) .library-tile :hover { … }

/* Yes */
:where(:root:not([data-navigating])) .library-tile:hover .card-cover { … }
```

`data-navigating` (a controller or the keys are in use), `data-ticking` and the like are on `<html>`. When one
changes, every element the rule's end could match is restyled. Ending on a class keeps that to the elements with the
class.

### 4. Never name a class or attribute inside `:has()` that changes often

A class or attribute named in any `:has()` makes a change of it, anywhere on the page, a `:has()` change (rule 2's
list is restyled). `.more-select:has(select.active)` made every hover restyle the page, because `.active` is toggled
all over. Likewise `[hidden]`: `main:has(> div:not([hidden]) …)` is why the focus box is shown and hidden with a class
and not `hidden`. Before putting a name inside `:has()`, search for what else sets it.

### 5. No `:focus-within` ahead of a card's parts

`.library-tile:focus-within .card-body { … }` restyled the page on every step in WebKit, which clears and sets
`:focus-within` on every ancestor of the focus. Use `.library-tile[data-focus] .card-body`.

## Rules for code

- **Don't put fast-changing values in React state the whole app reads.** Download progress went through the store and
  re-rendered the launcher a hundred times a second. Keep such values in an external store that only the component
  showing them subscribes to (`useJob`, `useJobs` in `store.tsx`).
- **Don't build a new object when nothing changed.** A catalog refresh that returned an equal but new catalog
  re-rendered every card (`mergedInto` in `store.tsx` returns the old one).
- **Don't show and hide with `hidden`, or toggle a widely used class, on something that changes with each step** (the
  focus box, the hints bar). See rule 4.
- **Measure before you write.** In a step's handler, read every position you need, then change the page. A read after
  a write (`getBoundingClientRect` after `focus()` or a class change) lays the page out again mid-step.
- **Don't ask the whole document the same question on every step.** `everywhere(selector)` in `spatial.ts` keeps a
  document-wide lookup until an element is added or removed or one of the attributes it watches changes. A step used
  to spend half its time asking for every control on the page. A selector that goes by something it doesn't watch
  (see `WATCHED_ATTRIBUTES` and `WATCHED_CLASSES`) must be added there first, or ask the document itself.
- **Don't tell the focus box where to go.** `spatial.ts` looks at where the focused control is while the box shows
  (each frame for a second after anything that may move the page, four times a second otherwise) and moves the box
  only if that changed. An animation, a transition or a layout change needs no call of its own. `haloMoved()` is
  only for a move that should show in the very next frame.
- **`spatial.ts`'s `move` runs on every step, over every control on the page.** Anything added to `candidates` or its
  filters runs thousands of times per press in a large library. Filter by something cheap (`closest`, `matches`)
  before anything that measures.

## Trying a change

Use a large library. The mock catalog can make one: `api.addApps(300)` (see `e2e/perf.test.js`).

To see what a step costs, in the launcher's DevTools (Ctrl+Shift+I in a dev build) record a Performance profile
while pressing a direction a few times, then click a "Recalculate style" bar: **Elements affected** should be tens,
not thousands. The Initiator and "Selector stats" (in the capture settings) show which change and which selectors.

Or count it the way the test does:

```sh
PERF_PRINT=1 pnpm --filter @quiver/e2e perf
```

```
A step with the keys: largest restyle 88 of 14588 elements (budget 300)
A step with a controller: largest restyle 88 of 14588 elements (budget 300)
The pointer going card to card: largest restyle 44 of 14588 elements (budget 300)
Back to top coming and going: largest restyle 923 of 14588 elements (budget 1500)
The mouse's first move after the keys: largest restyle 4240 of 14588 elements (budget 6000)
```

In a cloud session without Playwright's own Chromium, name one: `QUIVER_CHROMIUM=/opt/pw-browsers/chromium`.

## Known and lived with

- **Going between the mouse and the keys** flips `data-navigating`, which restyles each card's parts that have a hover
  look (about 14 per card). Once per switch, not per step.
- **An element added to or removed from the page** restyles each card's parts that a `X:has(…) Y` rule names (about
  3 per card). Fewer such rules, fewer parts.
- **`KNOWN_STATE_IN_HAS`** in the stylesheet test lists a few `:has(… :hover)` rules on Settings and cloud saves, from
  before the test. Take one off the list when its rule goes; don't add to it.

## What this has cost before

| What players saw | Cause | Rule |
| --- | --- | --- |
| The hover highlight skipping cards | `.more-select:has(select.active)` | 4 |
| Stutter between cards with the keys or a controller | A hover rule ending on `:hover` after `:root[data-navigating]`; the focus box using `hidden`; a new catalog object on each refresh | 3, 4, code |
| The whole launcher slow while downloading | Progress events in the app's React state | code |
| Slow steps after the Library's redesign | `:has(:focus-visible)` on cards and the banner, made worse by a rule ending on `:first-child` after a `:has()` | 1, 2 |
