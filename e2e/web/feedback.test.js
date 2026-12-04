/**
 * Sharing feedback on an app: the form starts on the installed release, asks for one (or Not sure) when it can't
 * tell, and anything but a "Runs great" answer needs a note before it's shared. Feedback is kept for each platform.
 */
import { after, test } from "node:test";
import assert from "node:assert/strict";
import { openApp, stop } from "./app.js";

after(stop);

const ID = "entry_test-port";
const RELEASE = "release_test-port_1.0.0";

/** Test Port's Player feedback tab, signed in, with its form open. */
async function form(installs) {
  const s = await openApp({
    state: { library: [{ id: ID, slug: "test-port", addedAt: 1 }], installs },
    config: { os: "linux", osVersion: "steamos 3.7.13", pcSpecs: { cpu: "AMD Custom APU 0405", gpu: "AMD Custom GPU 0405", ramGb: 14.5 } },
  });
  const { page } = s;
  await page.locator('article[data-slug="test-port"]').first().hover();
  await page.locator('article[data-slug="test-port"] .tile-info').first().click();
  await page.getByRole("tab", { name: /Player feedback/ }).click();
  await page.getByRole("button", { name: "Share how it ran" }).click();
  const dialog = page.locator('[role="dialog"]');
  await dialog.locator('form > button[type="button"]').last().click();
  await dialog.locator('input[autocomplete="username"]').fill("feedback");
  await dialog.locator('input[autocomplete="new-password"]').fill("a password for the test");
  await dialog.locator("button.primary").click();
  const editor = page.locator(".review-editor");
  await editor.waitFor();
  // The releases listed, so the form can start on the installed one.
  await editor.locator(`select option[value="${RELEASE}"]`).waitFor({ state: "attached" });
  return { ...s, editor, release: editor.locator("select").nth(1), note: editor.locator("textarea") };
}
const share = (editor) => editor.getByRole("button", { name: "Share", exact: true }).click();
const invalid = (field) => field.evaluate((el) => !el.validity.valid);

test(`a "Doesn't run" answer needs a note, and the installed release is the one it names`, async () => {
  const s = await form({ [ID]: { version: "1.0.0", releaseId: RELEASE, folder: "test-port", executables: [] } });
  try {
    const { editor, release, note } = s;
    assert.equal(await release.inputValue(), RELEASE, "the installed release, to start with");
    await editor.getByRole("button", { name: /^Doesn't run/ }).click();
    await share(editor);
    assert.ok(await invalid(note), "a note is asked for");
    assert.match(await note.getAttribute("placeholder"), /What went wrong/);
    assert.equal(s.api.reviews.length, 0, "nothing was shared");
    await note.fill("It closes at the title screen.");
    await share(editor);
    await editor.waitFor({ state: "detached" });
    const [sent] = s.api.reviews;
    assert.deepEqual(
      { result: sent.result, body: sent.body, platform: sent.platform, entryReleaseId: sent.entryReleaseId },
      { result: "broken", body: "It closes at the title screen.", platform: "linux", entryReleaseId: RELEASE },
    );
    // This computer's PC specs go with it, shown to other players.
    assert.deepEqual(sent.specs, { osVersion: "SteamOS 3.7.13", cpu: "AMD Custom APU 0405", gpu: "AMD Custom GPU 0405", ramGb: 14.5 });
    assert.equal(sent.specsPublic, true);
    assert.deepEqual(s.errors, []);
  } finally {
    await s.close();
  }
});

test(`not installed, the release is picked, or Not sure, before it's shared; a "Runs great" answer needs no note`, async () => {
  const s = await form({});
  try {
    const { editor, release, note } = s;
    assert.equal(await release.inputValue(), "", "no release picked for the player");
    await editor.getByRole("button", { name: /^Runs great/ }).click();
    await share(editor);
    assert.ok(await invalid(release), "a release is asked for");
    assert.ok(!(await invalid(note)), "but no note");
    assert.equal(s.api.reviews.length, 0, "nothing was shared");
    await release.selectOption({ label: "Not sure" });
    await share(editor);
    await editor.waitFor({ state: "detached" });
    const [sent] = s.api.reviews;
    assert.equal(sent.result, "runs");
    assert.equal(sent.entryReleaseId, undefined, "Not sure names no release");
    assert.deepEqual(s.errors, []);
  } finally {
    await s.close();
  }
});

test("PC specs can be kept from other players, and aren't sent for feedback on another platform", async () => {
  const s = await form({ [ID]: { version: "1.0.0", releaseId: RELEASE, folder: "test-port", executables: [] } });
  try {
    const { page, editor } = s;
    const box = editor.getByRole("checkbox", { name: "Show my PC specs to other players" });
    assert.ok(await box.isChecked(), "shown, to start with");
    await editor.locator(".review-specs").filter({ hasText: "SteamOS 3.7.13 · AMD Custom APU 0405 · AMD Custom GPU 0405 · 14.5 GB RAM" }).waitFor();
    await box.uncheck();
    await editor.getByRole("button", { name: "Share", exact: true }).click();
    await editor.waitFor({ state: "detached" });
    assert.equal(s.api.reviews[0].specsPublic, false);
    assert.ok(s.api.reviews[0].specs, "the developer still gets them");

    // On Windows, feedback says nothing of this Linux computer: no specs, and no box. It's feedback of its own, beside
    // the Linux one.
    await page.getByRole("button", { name: /Add another platform/ }).click();
    const again = page.locator(".review-editor");
    assert.equal(await again.locator("select").first().inputValue(), "", "a platform to choose");
    await again.locator("select").first().selectOption("windows");
    await again.getByText("This adds feedback for Windows. What you said for other platforms stays as it is.").waitFor();
    assert.equal(await again.getByRole("checkbox").count(), 0);
    await again.getByRole("button", { name: /^Runs great/ }).click();
    await again.locator("select").nth(1).selectOption({ label: "Not sure" });
    await again.getByRole("button", { name: "Share", exact: true }).click();
    await again.waitFor({ state: "detached" });
    assert.equal(s.api.reviews.at(-1).specs, undefined);
    await page.getByText("You've shared how it ran on Windows and Linux. Has anything changed since?").waitFor();
    // Updating starts on this computer's platform, with what was said for it.
    await page.getByRole("button", { name: /Update your notes/ }).click();
    const linux = page.locator(".review-editor");
    assert.equal(await linux.locator("select").first().inputValue(), "linux");
    await linux.getByText("This updates your feedback for Linux. What you said for other platforms stays as it is.").waitFor();
    assert.deepEqual(s.errors, []);
  } finally {
    await s.close();
  }
});
