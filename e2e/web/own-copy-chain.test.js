/**
 * Setting up a game's copies from their chips (own-copy-setup.tsx), for a game that takes several (a collection's
 * games, a game's discs): after the one asked for, the dialog goes on to the others not set up yet, each one
 * skippable, before Ready to play. A copy changed from its chip is the only one asked for.
 */
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { openApp, stop } from "./app.js";
import { installed } from "./controller.js";

after(stop);

// Like a port that asks for its ROM itself on first start: Quiver checks each one and says which file to pick.
const rom = (id, label) => ({ id, label, extensions: ["gbc"], accepted: [{ algo: "sha1", value: id.padEnd(40, "0").slice(0, 40).replace(/[^0-9a-f]/g, "a"), label: "GBC" }] });
const FILES = [rom("gold", "Gold ROM"), rom("silver", "Silver ROM"), rom("crystal", "Crystal ROM")];

async function open(state = {}) {
  const own = await openApp({ state: { ...installed, ...state }, prepare: (api) => api.setEntry("test-port", { launcher: { folderName: "test-port", setupFiles: FILES } }) });
  await own.page.evaluate(() => {
    const { invoke } = window.__TAURI_INTERNALS__;
    window.picked = 0;
    window.__TAURI_INTERNALS__.invoke = (cmd, args) => {
      if (cmd === "pick_copy") return Promise.resolve(`/home/player/roms/${args.file.id}.gbc`);
      if (cmd === "unpack_copy") return Promise.resolve(null);
      if (cmd === "check_copy") return Promise.resolve({ ok: true, verified: true, dump: "GBC", size: 8 });
      if (cmd === "place_copy") return Promise.resolve(null);
      return invoke(cmd, args);
    };
  });
  await own.page.locator('article[data-slug="test-port"]').first().hover();
  await own.page.locator('article[data-slug="test-port"] .tile-info').first().click();
  return own;
}

test("set up from a chip, the dialog goes on to the game's other copies, and Skip passes one", async () => {
  const own = await open();
  const { page } = own;
  try {
    await page.getByRole("button", { name: /Your copies: 0 of 3 set up/ }).click();
    await page.locator(".own-copy-chip", { hasText: "Gold ROM" }).click();
    const dialog = page.getByRole("dialog", { name: "Set up your copy for Test Port" });
    await dialog.getByRole("heading", { name: "Your copy: Gold ROM" }).waitFor();
    await dialog.getByText("1 of 3").waitFor();
    await dialog.getByRole("button", { name: "Choose a file…" }).click();
    // Not Ready to play yet: the next one.
    await dialog.getByRole("heading", { name: "Your copy: Silver ROM" }).waitFor();
    await dialog.getByText("2 of 3").waitFor();
    await dialog.getByRole("button", { name: "Skip", exact: true }).click();
    await dialog.getByRole("heading", { name: "Your copy: Crystal ROM" }).waitFor();
    await dialog.getByText("3 of 3").waitFor();
    // The last one has nothing to skip to.
    assert.equal(await dialog.getByRole("button", { name: "Skip", exact: true }).count(), 0);
    await dialog.getByRole("button", { name: "Choose a file…" }).click();
    await dialog.getByRole("heading", { name: "Ready to play" }).waitFor();
    await dialog.getByText("Your copies are good ones.").waitFor();
    await dialog.getByText("When Test Port asks for them, pick these files:").waitFor();
    assert.deepEqual(await dialog.locator(".own-copy-picks li").allInnerTexts(), ["Gold ROM: gold.gbc", "Crystal ROM: crystal.gbc"]);
    await dialog.getByRole("button", { name: "Close" }).click();
    await page.getByRole("button", { name: /Your copies: 2 of 3 set up/ }).waitFor();
    assert.deepEqual(own.errors, []);
  } finally {
    await own.close();
  }
});

test("changing a copy that's set up asks only for that one", async () => {
  const at = Date.now();
  const own = await open({ installs: { ...installed.installs, "entry_test-port": { ...installed.installs["entry_test-port"], copies: { gold: { path: "/home/player/roms/old.gbc", verified: true, dump: "GBC", at } } } } });
  const { page } = own;
  try {
    await page.getByRole("button", { name: /Your copies: 1 of 3 set up/ }).click();
    await page.locator(".own-copy-chip", { hasText: "Gold ROM" }).click();
    const dialog = page.getByRole("dialog", { name: "Set up your copy for Test Port" });
    await dialog.getByRole("heading", { name: "Your copy: Gold ROM" }).waitFor();
    assert.equal(await dialog.getByText("1 of").count(), 0);
    await dialog.getByRole("button", { name: "Choose a file…" }).click();
    await dialog.getByRole("heading", { name: "Ready to play" }).waitFor();
    await dialog.getByText("When Test Port asks for it, pick this file: gold.gbc").waitFor();
    assert.deepEqual(own.errors, []);
  } finally {
    await own.close();
  }
});
