/**
 * How much of the page the browser restyles as a player moves through a large library: a step of the keys or a
 * controller, the pointer going card to card, something coming onto the page. A handful of elements each, when the
 * stylesheets are right; every element on the page when a selector isn't (docs/ui-performance.md has which, and why),
 * and then each step takes a tenth of a second or more in a library of a few hundred apps, where it took a few
 * thousandths.
 *
 * Counted, not timed, so it says the same on a slow CI runner as on a fast computer: Chromium's trace gives each
 * restyle's element count (WebView2, Windows' webview, is Chromium; WebKit has no such count). The launcher's web
 * side on its own, at a window's size, the Rust side stood in for (stand-in.js).
 *
 * QUIVER_CHROMIUM names a Chromium to use in place of Playwright's own. PERF_PRINT=1 prints every count.
 */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";
import { startMockApi } from "./mock-api.js";
import { standInForRust } from "./stand-in.js";

const launcher = resolve(import.meta.dirname, "../apps/launcher");
/** A library large enough that restyling all of it is far from restyling a card: about 14,000 elements. */
const APPS = 300;
/**
 * The most elements one restyle may touch. A step's is the card left and the card come to (about 100 at most); the
 * rest are what's known and lived with, a little over what they are now, so they don't grow unseen:
 * something added to the page restyles each card's parts that a :has() rule names (about 900), and going between the
 * mouse and the keys (the root's data-navigating) each card's parts with a hover look (about 4,300).
 */
const BUDGET = { step: 300, added: 1500, modeSwitch: 6000 };

let vite, browser, api, page, emit;
const trace = join(mkdtempSync(join(tmpdir(), "quiver-perf-")), "trace.json");

before(async () => {
  const { createServer } = await import(pathToFileURL(createRequire(`${launcher}/`).resolve("vite")).href);
  vite = await createServer({ root: launcher, configFile: `${launcher}/vite.config.ts`, logLevel: "error", server: { port: 0, strictPort: false } });
  await vite.listen();
  api = await startMockApi();
  api.addApps(APPS, (i) => ({ consoles: [["n64", "snes", "gba"][i % 3]] }));
  const library = [];
  const installs = {};
  for (let i = 1; i <= APPS; i++) {
    library.push({ id: `entry_app-${i}`, slug: `app-${i}`, addedAt: Date.now() - i * 1000 });
    // Two in three installed, so both kinds of card (Play, Install) are there.
    if (i % 3) installs[`entry_app-${i}`] = { version: "1.0.0", folder: `app-${i}`, executables: [], lastPlayed: Date.now() - i * 60_000, playTime: 100 * i };
  }
  browser = await chromium.launch({ executablePath: process.env.QUIVER_CHROMIUM || undefined });
  const context = await browser.newContext({ viewport: { width: 1600, height: 900 } });
  context.setDefaultNavigationTimeout(90000);
  page = await context.newPage();
  await page.addInitScript(standInForRust, { api: api.api, state: { library, installs, settings: {} }, config: { convex: api.convex, accountApi: api.account, githubApi: api.github, gitlabApi: api.gitlab } });
  await page.goto(vite.resolvedUrls.local[0]);
  await page.locator("article[data-slug]").first().waitFor({ timeout: 60000 });
  await page.waitForFunction((n) => document.querySelectorAll("article[data-slug]").length >= n, APPS, { timeout: 60000 });
  // Its pictures and first effects done with.
  await page.waitForTimeout(2000);
  emit = (event, payload) => page.evaluate(([event, payload]) => window.__TAURI_INTERNALS__.invoke("plugin:event|emit", { event, payload }), [event, payload]);
  // The focus on a card, by the keys: down past the banner and the search.
  await page.mouse.move(800, 20);
  for (let i = 0; i < 10 && !(await onCard()); i++) {
    await page.keyboard.press("ArrowDown");
    await page.waitForTimeout(300);
  }
  assert.ok(await onCard(), "the keys reached a card");
});

after(async () => {
  await browser?.close();
  await vite?.close();
  api?.close();
});

const onCard = () => page.evaluate(() => !!document.activeElement?.closest("article[data-slug]"));

/** The element count of each restyle while `action` runs and the page settles, largest first. */
async function restyles(action) {
  await browser.startTracing(page, { path: trace, categories: ["devtools.timeline", "disabled-by-default-devtools.timeline"] });
  try {
    await action();
    await page.waitForTimeout(400);
  } finally {
    await browser.stopTracing();
  }
  const counts = JSON.parse(readFileSync(trace, "utf8"))
    .traceEvents.filter((e) => e.name === "UpdateLayoutTree" && e.args?.elementCount !== undefined)
    .map((e) => e.args.elementCount)
    .sort((a, b) => b - a);
  return counts;
}

async function check(what, budget, action) {
  const counts = await restyles(action);
  const total = await page.evaluate(() => document.querySelectorAll("*").length);
  if (process.env.PERF_PRINT) console.log(`${what}: largest restyle ${counts[0] ?? 0} of ${total} elements (budget ${budget}); the next: ${counts.slice(1, 6).join(", ")}`);
  assert.ok(counts.length > 0, `${what}: the browser restyled something, so the count is real`);
  assert.ok(
    counts[0] <= budget,
    `${what} restyled ${counts[0]} of the page's ${total} elements at once (budget ${budget}). A selector is making the browser restyle far more than what changed: see docs/ui-performance.md.`,
  );
}

/** Cards in sight, as [x, y] of each one's middle. */
const cardsInSight = () =>
  page.evaluate(() =>
    [...document.querySelectorAll("article[data-slug]")]
      .map((a) => a.getBoundingClientRect())
      .filter((r) => r.top > 100 && r.bottom < innerHeight)
      .slice(0, 6)
      .map((r) => [r.x + r.width / 2, r.y + r.height / 2]),
  );

test("the library has a large library's worth of elements", async () => {
  assert.ok((await page.evaluate(() => document.querySelectorAll("*").length)) > 10000);
});

// Each way and back, staying on two rows: far enough down the page Back to top comes onto it, which has a test of its own.
test("a step with the keys restyles the cards it leaves and comes to, not the page", async () => {
  await check("A step with the keys", BUDGET.step, async () => {
    for (const key of ["ArrowRight", "ArrowRight", "ArrowDown", "ArrowLeft", "ArrowUp", "ArrowLeft"]) {
      await page.keyboard.press(key);
      await page.waitForTimeout(250);
    }
  });
  assert.ok(await onCard(), "the focus is still on a card");
});

test("a step with a controller restyles the cards it leaves and comes to, not the page", async () => {
  await check("A step with a controller", BUDGET.step, async () => {
    for (const key of ["DPadRight", "DPadRight", "DPadDown", "DPadLeft", "DPadUp", "DPadLeft"]) {
      await emit("pad", { key, down: true });
      await emit("pad", { key, down: false });
      await page.waitForTimeout(250);
    }
  });
  assert.ok(await onCard(), "the focus is still on a card");
});

test("the mouse, taken up after the keys, restyles the cards' hover looks and no more", async () => {
  const [[x, y]] = await cardsInSight();
  await check("The mouse's first move after the keys", BUDGET.modeSwitch, () => page.mouse.move(x, y, { steps: 3 }));
});

test("the pointer going card to card restyles those cards, not the page", async () => {
  const cards = await cardsInSight();
  await check("The pointer going card to card", BUDGET.step, async () => {
    for (const [x, y] of cards) {
      await page.mouse.move(x, y, { steps: 4 });
      await page.waitForTimeout(200);
    }
  });
});

test("something coming onto the page (Back to top, as it scrolls) doesn't restyle the page", async () => {
  // Scrolled by script, not the wheel, which a banner under the pointer takes for itself.
  const scrollTo = (screens) => page.evaluate((screens) => void (document.querySelector(".shell > main").scrollTop = screens * innerHeight), screens);
  await scrollTo(0);
  await page.locator(".back-to-top").waitFor({ state: "detached" });
  await check("Back to top coming and going", BUDGET.added, async () => {
    await scrollTo(2);
    await page.locator(".back-to-top").waitFor();
    await scrollTo(0);
    await page.locator(".back-to-top").waitFor({ state: "detached" });
  });
});

test("the keys, taken up after the mouse, restyle the cards' hover looks and no more", async () => {
  await check("The first key after the mouse", BUDGET.modeSwitch, () => page.keyboard.press("ArrowRight"));
});
