/**
 * View options (library-view.tsx) stays open as its choices change the library around its button: Sticky search bar
 * puts the bar in a box of its own, Playlists Side or Hide moves the library beside a panel or back, and Layout Grid or
 * List puts it in another page (whose own View options button opens it again).
 */
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { openApp, stop } from "./app.js";

after(() => stop());

const state = {
  settings: { library: {} },
  library: [
    { id: "entry_test-port", slug: "test-port", addedAt: 2 },
    { id: "entry_test-remake", slug: "test-remake", addedAt: 1 },
  ],
  installs: {
    "entry_test-port": {
      version: "1.0.0",
      folder: "test-port",
      executables: [],
    },
  },
};

test("View options stays open as Sticky search bar, Playlists and Layout change", async () => {
  const s = await openApp({ state });
  const { page } = s;
  try {
    await page.locator(".library-grid article").first().waitFor();
    const panel = page.locator(".view-panel:has(.view-section)");
    await page.getByRole("button", { name: /^Library look/ }).first().click();
    await panel.waitFor();
    const section = async (id) => {
      const head = panel.locator(
        `.view-section[data-section='${id}'] > .view-section-head`,
      );
      if ((await head.getAttribute("aria-expanded")) !== "true") {
        await head.click();
        // The tab before fades out first.
        await page.waitForTimeout(300);
      }
      return panel.locator(
        `.view-section[data-section='${id}'] > .view-section-body`,
      );
    };
    const stillOpen = async (what) => {
      await page.waitForTimeout(300);
      assert.equal(await panel.count(), 1, `View options open after ${what}`);
      assert.ok(await panel.isVisible(), `View options shows after ${what}`);
    };
    const sticky = (await section("search-bar")).getByRole("checkbox", {
      name: "Sticky search bar",
    });
    await sticky.click();
    await s.until(() =>
      page
        .locator(".library-sticky")
        .count()
        .then((n) => n === 1),
    );
    await stillOpen("Sticky search bar on");
    await sticky.click();
    await s.until(() =>
      page
        .locator(".library-sticky")
        .count()
        .then((n) => n === 0),
    );
    await stillOpen("Sticky search bar off");
    for (const place of ["Side", "Hide", "Top"]) {
      await (await section("playlists"))
        .getByRole("button", { name: place, exact: true })
        .click();
      await stillOpen(`Playlists ${place}`);
    }
    await s.until(() =>
      page
        .locator(".library-panelled")
        .count()
        .then((n) => n === 0),
    );
    await (await section("layout"))
      .getByRole("button", { name: "List", exact: true })
      .click();
    await page.locator(".library-sidebar").waitFor();
    await stillOpen("Layout List");
    // The List layout has its own search and its playlists in its Show menu: those sections aren't in it.
    for (const id of ["search-bar", "playlists"])
      assert.equal(
        await panel.locator(`.view-section[data-section='${id}']`).count(),
        0,
        `no ${id} in List`,
      );
    await (await section("layout"))
      .getByRole("button", { name: "Grid", exact: true })
      .click();
    await page.locator(".library-grid").waitFor();
    await stillOpen("Layout Grid");
    for (const id of ["search-bar", "playlists"])
      assert.equal(
        await panel.locator(`.view-section[data-section='${id}']`).count(),
        1,
        `${id} back in Grid`,
      );
    // Escape still closes it, and it doesn't open again by itself.
    await page.keyboard.press("Escape");
    await page.waitForTimeout(300);
    assert.equal(await panel.count(), 0, "closed by Escape");
    assert.deepEqual(s.errors, []);
  } finally {
    await s.close();
  }
});
