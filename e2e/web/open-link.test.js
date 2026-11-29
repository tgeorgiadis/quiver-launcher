/**
 * quiverlauncher:// links (links.rs), as Open in Quiver Launcher on an app's page on quiverlauncher.com makes: the
 * app's page opens over whatever is showing.
 */
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { openApp, stop } from "./app.js";

after(stop);

/** Hands the page a link as the Rust side would: kept for take_links, then the open-links event. */
async function link(s, target) {
  await s.page.evaluate((target) => (window.__links ??= []).push(target), target);
  await s.emit("open-links", null);
}

test("a link to an app opens its page over the library", async () => {
  const s = await openApp();
  try {
    await link(s, { kind: "app", slug: "test-port" });
    await s.page.locator(".app-page .app-title", { hasText: "Test Port" }).waitFor();
    assert.deepEqual(s.errors, []);
  } finally {
    await s.close();
  }
});

test("a link to an app the catalog doesn't have says so", async () => {
  const s = await openApp();
  try {
    await link(s, { kind: "app", slug: "no-such-app" });
    await s.page.getByText("Quiver's catalog has no app at that address.").waitFor();
    assert.deepEqual(s.errors, []);
  } finally {
    await s.close();
  }
});

test("a link to no page Quiver knows leaves it as it is", async () => {
  const s = await openApp();
  try {
    await link(s, { kind: "home" });
    await s.page.waitForTimeout(300);
    assert.equal(await s.page.locator(".app-page").count(), 0);
    assert.deepEqual(s.errors, []);
  } finally {
    await s.close();
  }
});
