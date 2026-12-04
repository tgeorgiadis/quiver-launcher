/**
 * An app's page asked for ahead (app-memory.ts, App.tsx): what resting on its card asks the site, and that the page
 * still opens whole from it. Only what the site keeps a copy of for every launcher is asked ahead (the details, the
 * README, every release's first page); the newest releases and the developer's profile, which it doesn't, used to be
 * asked with every card and were most of what the site's database read.
 */
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { openApp, stop } from "./app.js";

const library = { library: [{ id: "entry_test-port", slug: "test-port", addedAt: 1 }], installs: {} };
const CARD = 'article[data-slug="test-port"]';
/** The requests about Test Port's page: not the list the launcher checks for updates from as it starts (limit=100). */
const asked = (s) => s.api.apiRequests().filter((r) => !r.includes("limit=100") || r.includes("release-history"));
const NEWEST = "/api/v1/apps/test-port/releases?limit=5";
const PROFILE = "/api/v1/developers/quiver-tester";
const openPage = async (s) => {
  await s.page.locator(CARD).first().hover();
  await s.until(() => asked(s).includes("/api/v1/apps/test-port/readme"));
  await s.page.locator(`${CARD} .card-open`).first().click();
  await s.page.locator(".app-page").waitFor();
};

after(stop);

test("resting on a card asks for its details and README, and the page opens with the badges and discussion count they carry", async () => {
  const s = await openApp({ state: library, prepare: (api) => api.setDetail("test-port", { developerBadges: { trusted: true, verified: false }, discussionCount: 3 }) });
  try {
    await openPage(s);
    // Who made it, linked to their profile, with the badge the details gave: no profile asked for.
    await s.page.locator(".developer-link").first().waitFor();
    assert.equal(await s.page.locator(".trusted-badge").first().innerText().then((text) => text.trim()), "Trusted creator");
    assert.equal(await s.page.locator(".verified-developer-badge").count(), 0);
    // The Discussions tab's count, with no live site to ask.
    assert.match(await s.page.getByRole("tab", { name: /Discussions/ }).innerText(), /3/);
    assert.ok(asked(s).includes("/api/v1/apps/test-port"), "its details were asked for");
    assert.ok(asked(s).includes("/api/v1/apps/test-port/release-history?limit=100"), "and every release's first page, which the site keeps a copy of");
    assert.ok(!asked(s).includes(NEWEST), `the newest releases weren't: ${asked(s).join(", ")}`);
    assert.ok(!asked(s).some((r) => r.startsWith("/api/v1/developers/")), "nor the developer's profile");
    // The feedback form lists the newest releases: asked for once the pointer comes to its tab.
    await s.page.getByRole("tab", { name: /Player feedback/ }).hover();
    await s.until(() => asked(s).includes(NEWEST));
    assert.deepEqual(s.errors, []);
  } finally {
    await s.close();
  }
});

test("a site whose details don't carry the badges yet is asked for the developer's profile, as before", async () => {
  const s = await openApp({ state: library });
  try {
    await openPage(s);
    await s.until(() => asked(s).includes(PROFILE));
    assert.ok(!asked(s).includes(NEWEST), "the newest releases still wait for Player feedback");
    assert.deepEqual(s.errors, []);
  } finally {
    await s.close();
  }
});

test("the focus going along a row asks for the card it stops on, not each one it passes", async () => {
  const s = await openApp({ state: library, prepare: (api) => api.addApps(6) });
  try {
    await s.page.getByRole("button", { name: "Discover" }).first().click();
    // Three apps' cards: Discover may show one app on two shelves, and going from one to the other is still resting on it.
    const shown = () => s.page.evaluate(() => [...new Set([...document.querySelectorAll("article[data-slug] .card-open")].map((open) => open.closest("article").getAttribute("data-slug")))].slice(0, 3));
    await s.until(async () => (await shown()).length === 3);
    const slugs = await shown();
    const details = () => s.api.apiRequests().filter((r) => slugs.some((slug) => r === `/api/v1/apps/${slug}`));
    const from = details().length;
    // As a controller's presses in a row move it: on each card for less than the focus rests before it's asked for.
    // Timed in the page, so a slow round trip to it can't make a card passed look like one stopped on.
    await s.page.evaluate(async (slugs) => {
      for (const [i, slug] of slugs.entries()) {
        document.querySelector(`article[data-slug="${slug}"] .card-open`).focus();
        if (i < 2) await new Promise((done) => setTimeout(done, 200));
      }
    }, slugs);
    await s.until(() => details().length > from);
    await s.page.waitForTimeout(400);
    assert.deepEqual(details().slice(from), [`/api/v1/apps/${slugs[2]}`]);
    assert.deepEqual(s.errors, []);
  } finally {
    await s.close();
  }
});
