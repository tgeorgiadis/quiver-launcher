/**
 * A library card's menu has the app's repository, as Discover's does (issue 628): View on GitHub opens it in the browser.
 */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { openApp, stop } from "./app.js";

const state = {
  settings: {},
  library: [{ id: "entry_test-port", slug: "test-port", addedAt: Date.now() - 86400_000 }],
  installs: { "entry_test-port": { version: "1.0.0", folder: "test-port", executables: [], lastPlayed: Date.now() - 3600_000, playTime: 5400 } },
};
let s;

before(async () => (s = await openApp({ state })));
after(async () => {
  await s?.close();
  await stop();
});

test("a library card's menu opens the app's repository", async () => {
  const { page } = s;
  await page.locator('.library-tile article[data-slug="test-port"], article[data-slug="test-port"]').first().click({ button: "right" });
  const item = page.locator('[role="menu"]').getByRole("menuitem", { name: "View on GitHub", exact: true });
  await item.click();
  assert.deepEqual(
    await page.evaluate(() => window.__calls.filter((c) => c.cmd === "open_url").map((c) => c.args.url)),
    ["https://github.com/quiver/test-port"],
  );
  assert.equal(await page.locator('[role="menu"]').count(), 0, "the menu closed");
});
