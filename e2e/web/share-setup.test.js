/**
 * Share your setup: a port the catalog has no easy setup for asks the player who has played it how they set it up.
 * They add the file it needed, say where it went, and it's sent to the site with the file's name, size and hash.
 */
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { openApp, stop } from "./app.js";

after(stop);

const ID = "entry_test-port";
const ROM = "/home/player/Games/Quiver/test-port/roms/baserom.us.z64";
const DISC = "/home/player/roms/Test Game (USA).iso";
const SHA1 = "d6133ace5afaa0882cf214cf88daba39e266c078";
const SHOTS = process.env.QUIVER_SHOTS;

/** A picture for a person, once what slides in has settled and the sync notice has gone. */
const shot = async (page, name) => {
  if (!SHOTS) return;
  await page.waitForTimeout(900);
  await page.locator(".toast").waitFor({ state: "detached", timeout: 8000 }).catch(() => {});
  await page.screenshot({ path: `${SHOTS}/${name}.png` });
};

/** Test Port's page, installed and played. */
async function page(more = {}) {
  const s = await openApp({
    state: {
      library: [{ id: ID, slug: "test-port", addedAt: 1 }],
      installs: { [ID]: { version: "1.0.0", folder: "test-port", executables: [], lastPlayed: 5 } },
      pickCopy: ROM,
      sharedCopies: {
        [ROM]: { name: "baserom.us.z64", folder: false, size: 33554432, sha1: SHA1, inside: "roms/baserom.us.z64", contains: [] },
        [DISC]: { name: "Test Game (USA).iso", folder: false, size: 1883996160, sha1: "0".repeat(40), inside: null, contains: [] },
      },
      ...more,
    },
    ...(process.env.QUIVER_SHOT_WIDTH ? { width: Number(process.env.QUIVER_SHOT_WIDTH), height: 844 } : {}),
  });
  await s.page.locator('article[data-slug="test-port"]').first().hover();
  await s.page.locator('article[data-slug="test-port"] .tile-info').first().click();
  return s;
}

/** Signs up in the dialog that Share your setup opens when signed out. */
async function signUp(page) {
  const dialog = page.locator('[role="dialog"]');
  await dialog.locator('form > button[type="button"]').last().click();
  await dialog.locator('input[autocomplete="username"]').fill("sharer");
  await dialog.locator('input[autocomplete="new-password"]').fill("a password for the test");
  await dialog.locator("button.primary").click();
}

test("a played port without easy setup asks for the player's setup, and sends what they add", async () => {
  const s = await page();
  const { page: p } = s;
  const prompt = p.locator(".share-setup-prompt");
  await prompt.waitFor();
  assert.match(await prompt.innerText(), /No easy setup yet/);
  if (SHOTS) await prompt.scrollIntoViewIfNeeded();
  await shot(p, "1-app-page");
  await prompt.getByRole("button", { name: "Share your setup" }).click();
  await signUp(p);
  const form = p.locator(".share-setup-form");
  await form.waitFor();
  await shot(p, "2-form-empty");
  // Nothing added yet: it says what's needed.
  await form.getByRole("button", { name: "Share", exact: true }).click();
  assert.match(await form.locator('p[role="status"]').last().innerText(), /Add the file/);
  await form.getByRole("button", { name: "Add a file" }).click();
  const row = form.locator(".share-setup-file");
  await row.waitFor();
  // A file in the app's folder goes where it is.
  assert.equal(await row.getByRole("radio", { name: "I put it in the app's folder" }).isChecked(), true);
  assert.equal(await row.locator("input:not([type])").first().inputValue(), "roms/baserom.us.z64");
  await row.locator("input:not([type])").last().fill("Test Game (US) ROM");
  await form.locator("textarea").fill("It needs the US version.");
  await shot(p, "3-form-filled");
  await form.getByRole("button", { name: "Share", exact: true }).click();
  await p.locator(".correction-thanks").waitFor();
  await shot(p, "4-thanks");
  const [sent] = s.api.setups;
  assert.deepEqual(
    { slug: sent.slug, os: sent.os, version: sent.version, files: sent.files, note: sent.note, credit: sent.credit },
    {
      slug: "test-port",
      os: "linux",
      version: "1.0.0",
      files: [{ name: "baserom.us.z64", size: 33554432, sha1: SHA1, label: "Test Game (US) ROM", destination: "roms/baserom.us.z64" }],
      note: "It needs the US version.",
      credit: true,
    },
  );
  await p.getByRole("button", { name: "Done" }).click();
  // The page says where it stands, in place of asking.
  const status = p.locator('section[aria-label="Your setup"]');
  await status.waitFor();
  assert.match(await status.innerText(), /You shared your setup/);
  assert.equal(await prompt.count(), 0);
  await shot(p, "5-waiting");
  assert.deepEqual(s.errors, []);
  await s.close();
});

test("a file kept elsewhere is one the game asked for, until the player says where it went", async () => {
  const s = await page({ pickCopy: DISC });
  const { page: p } = s;
  await p.getByRole("button", { name: "More" }).click();
  await shot(p, "6-menu");
  await p.getByRole("menuitem", { name: /Share your setup/ }).click();
  await signUp(p);
  const form = p.locator(".share-setup-form");
  await form.getByRole("button", { name: "Add a file" }).click();
  const row = form.locator(".share-setup-file");
  assert.equal(await row.getByRole("radio", { name: "The game asked me for it" }).isChecked(), true);
  await shot(p, "7-game-asked");
  await row.getByRole("radio", { name: "I put it in the app's folder" }).check();
  await row.locator("input:not([type])").first().fill("../disc.iso");
  await form.getByRole("button", { name: "Share", exact: true }).click();
  assert.match(await form.locator('p[role="status"]').last().innerText(), /Say where/);
  assert.equal(s.api.setups.length, 0);
  await row.getByRole("radio", { name: "The game asked me for it" }).check();
  await form.getByRole("button", { name: "Share", exact: true }).click();
  await p.locator(".correction-thanks").waitFor();
  assert.deepEqual(s.api.setups[0].files, [{ name: "Test Game (USA).iso", size: 1883996160, sha1: "0".repeat(40) }]);
  await s.close();
});

test("Not now stops the page asking, and an app never played isn't asked about", async () => {
  const s = await page();
  const prompt = s.page.locator(".share-setup-prompt");
  await prompt.getByRole("button", { name: "Not now" }).click();
  await prompt.waitFor({ state: "detached" });
  await s.close();
  const fresh = await page({ installs: { [ID]: { version: "1.0.0", folder: "test-port", executables: [] } } });
  await fresh.page.locator(".app-page").first().waitFor();
  assert.equal(await fresh.page.locator(".share-setup-prompt").count(), 0);
  await fresh.close();
});
