/**
 * The New playlist form: its filters' lists (System, Project type) open in it rather than submitting it, which asked
 * for a name with the browser's own bubble or, with one typed, saved and closed it; and Save waits for a name.
 */
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { openApp, stop } from "./app.js";

after(() => stop());

const state = {
  library: [
    { id: "entry_test-port", slug: "test-port", addedAt: 3 },
    { id: "entry_tampered-port", slug: "tampered-port", addedAt: 2 },
  ],
  collections: [],
};

test("System and Project type open their lists in the form, and Save waits for a name", async () => {
  const s = await openApp({ state });
  const { page } = s;
  try {
    await page.locator("article[data-slug='test-port']").waitFor();
    await page.getByRole("button", { name: "Add a playlist" }).click();
    await page.getByRole("menuitem", { name: "New playlist" }).click();
    const dialog = page.getByRole("dialog", { name: "New playlist" });
    const name = dialog.getByRole("textbox", { name: "Playlist name" });
    const save = dialog.getByRole("button", { name: "Save", exact: true });
    await name.waitFor();
    assert.equal(await save.isDisabled(), true, "no name, no Save");
    await name.press("Enter");
    assert.equal(await dialog.isVisible(), true);

    // With no name: the list opens, and no bubble asks for one.
    await dialog.getByRole("button", { name: /^System: / }).click();
    const menu = page.getByRole("menu", { name: "System" });
    await menu.waitFor();
    assert.equal(await name.evaluate((el) => el.matches(":invalid")), false);
    await page.keyboard.press("Escape");
    await menu.waitFor({ state: "detached" });
    assert.equal(await dialog.isVisible(), true, "Escape closes only the list");

    // With a name: the form stays open while a system is ticked, and Save keeps it.
    await name.fill("Nintendo");
    await dialog.getByRole("button", { name: /^System: / }).click();
    await menu.getByRole("menuitemcheckbox", { name: "Nintendo 64" }).click();
    assert.equal(await dialog.isVisible(), true, "ticking a system keeps the form open");
    await dialog.getByRole("button", { name: /^Project type: / }).click();
    await page.getByRole("menu", { name: "Project type" }).waitFor();
    assert.equal(await dialog.isVisible(), true);
    await page.keyboard.press("Escape");
    await dialog.getByRole("button", { name: "Remove filter Nintendo 64" }).waitFor();
    await save.click();
    await dialog.waitFor({ state: "detached" });
    await page.getByRole("button", { name: /Nintendo/ }).first().waitFor();
  } finally {
    await s.close();
  }
});
