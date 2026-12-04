/**
 * Settings and Downloads with a controller, and the library's background Settings chooses. (controller.js has what these share.)
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { openApp } from "./app.js";
import { app, back, everything, installed, open, page, pause, s, where, useSharedApp } from "./controller.js";
import * as reach from "../reach.js";

useSharedApp();

test("into Settings' list from the section beside it, the d-pad lands on the section open", async () => {
  await page.locator(".topbar button[aria-label='Settings']").click();
  await page.locator(".settings-nav").waitFor();
  await page.locator('.settings-nav [data-section="updates"]').click();
  await pause(100);
  await reach.pressOn(app, ".settings-pane button, .settings-pane input, .settings-pane select", "DPadLeft");
  assert.equal(await app.execute(() => document.activeElement?.getAttribute("data-section")), "updates");
});

test("the player's picture shows behind the library's grid and nowhere else, and Settings chooses it", async () => {
  const picture = "/home/player/Pictures/wall.png";
  const s2 = await openApp({ state: { ...installed, pickBackground: picture } });
  const { page: p, app: a } = s2;
  const behind = p.locator(".library-background img");
  const settingsOpen = async (name) => {
    await p.locator(".topbar button[aria-label='Settings']").click();
    await p.locator(".settings-nav button", { hasText: name }).first().click();
  };
  try {
    await p.locator(".library-grid").waitFor();
    assert.equal(await behind.count(), 0, "none until the player chooses one");

    await settingsOpen("Library");
    // In Library look (folded at first), its Background section (folded too).
    await p.locator('section[aria-label="Library look"] > h3').click();
    const setting = p.locator('.view-section[data-section="background"]');
    await setting.locator(":scope > .view-section-head").click();
    // Choosing a picture is greyed out until its Picture style is picked.
    await setting.locator(".segmented button", { hasText: "Picture" }).click();
    await setting.locator("button", { hasText: "Choose a picture…" }).waitFor();
    await reach.install(a);
    assert.doesNotMatch(await reach.pressOn(a, '.view-section[data-section="background"] button', "South", { text: "Choose a picture…" }), /^not reached/);
    await setting.getByText("wall.png").waitFor();
    const preview = setting.locator(".background-preview img");
    await preview.waitFor();
    // Its Opacity, for whatever's behind the grid: 4 steps, to 100%, shown in the Library look preview.
    await setting.locator('.level-slider input[type="range"][aria-label="Opacity"]').fill("3");
    await s2.until(() => p.locator(".look-backdrop").evaluate((b) => b.style.opacity === "1"));

    await s2.page.locator(".topbar nav button", { hasText: "Library" }).click();
    await behind.waitFor({ state: "attached" });
    // The picture at its full strength, 60% (past it a bright one is too strong for the words over it), its layer at the slider's 100%.
    assert.equal(await behind.evaluate((i) => i.style.opacity), "0.6");
    assert.equal(await behind.evaluate((i) => i.parentElement.style.opacity), "1");
    const placed = await behind.evaluate((i) => {
      const bar = document.querySelector(".topbar").getBoundingClientRect();
      const card = document.querySelector(".library-tile").getBoundingClientRect();
      const box = i.getBoundingClientRect();
      return { wide: box.width === innerWidth, tall: box.height === innerHeight, shown: i.naturalWidth > 0, overBar: document.elementFromPoint(bar.x + bar.width / 2, bar.y + bar.height / 2) === i, overCard: document.elementFromPoint(card.x + card.width / 2, card.y + card.height / 2) === i };
    });
    assert.deepEqual(placed, { wide: true, tall: true, shown: true, overBar: false, overCard: false });
    const scroller = p.locator(".shell > main");
    await scroller.evaluate((m) => m.scrollTo(0, 200));
    assert.equal(await behind.evaluate((i) => i.getBoundingClientRect().y), 0, "stays put as the cards scroll");

    await p.locator(".topbar nav button", { hasText: "Discover" }).click();
    await behind.waitFor({ state: "detached" });
    await p.locator(".topbar nav button", { hasText: "Library" }).click();
    await behind.waitFor({ state: "attached" });
    // The cards in full sight, and the mouse moved, as a player's is, for their hover looks (not while the keys were
    // last used): hovered, the card shows its App page button.
    await scroller.evaluate((m) => m.scrollTo(0, 0));
    // A real mouse's move takes the keys' flag off (spatial.ts); WebKit's driven moves carry no movement to do it.
    await p.evaluate(() => document.documentElement.removeAttribute("data-navigating"));
    await p.mouse.move(1, 1);
    await p.locator(".library-tile").first().hover();
    await p.locator(".library-tile .card-open").first().click();
    await p.locator(".app-page").first().waitFor();
    assert.equal(await behind.isVisible(), false, "not behind an app's page");
    await reach.press(a, "East");
    await behind.waitFor();

    await settingsOpen("Library");
    // Library look and its Background section, folded again or not.
    const look = p.locator('section[aria-label="Library look"] > h3');
    if ((await look.getAttribute("aria-expanded")) === "false") await look.click();
    const head = setting.locator(":scope > .view-section-head");
    if ((await head.getAttribute("aria-expanded")) === "false") await head.click();
    await setting.locator("button", { hasText: "Remove" }).click();
    await setting.locator("button", { hasText: "Choose a picture…" }).waitFor();
    await p.locator(".topbar nav button", { hasText: "Library" }).click();
    await p.locator(".library-grid").waitFor();
    // Gone once the library, back as it was, takes the change (kept-screen.tsx).
    await behind.waitFor({ state: "detached" });
  } finally {
    await s2.close();
  }

  // The List layout keeps its own background, with the picture still chosen for the grid.
  const s3 = await openApp({ state: { ...installed, settings: { libraryBackground: picture, library: { layout: "sidebar" } } } });
  try {
    await s3.page.locator(".library-split").waitFor();
    assert.equal(await s3.page.locator(".library-background").count(), 0);
  } finally {
    await s3.close();
  }

  // A file moved or deleted since: Settings says so, and the library goes on without it.
  const s4 = await openApp({ state: { ...installed, settings: { libraryBackground: "/home/player/Pictures/missing.png" } } });
  try {
    await s4.page.locator(".library-grid").waitFor();
    assert.equal(await s4.page.locator(".library-background").count(), 0);
    await s4.page.locator(".topbar button[aria-label='Settings']").click();
    await s4.page.locator(".settings-nav button", { hasText: "Library" }).first().click();
    // Library look and its Background section, folded at first, opened.
    const look4 = s4.page.locator('section[aria-label="Library look"] > h3');
    if ((await look4.getAttribute("aria-expanded")) === "false") await look4.click();
    const head4 = s4.page.locator('.view-section[data-section="background"] > .view-section-head');
    if ((await head4.getAttribute("aria-expanded")) === "false") await head4.click();
    await s4.page.getByText("Quiver couldn't show that picture.", { exact: false }).waitFor();
  } finally {
    await s4.close();
  }
});

test("Settings' list stays on the screen as the page scrolls, in a window with just room for it", async () => {
  // Room for the list's nine sections, and little more: 43 pixels a section.
  const s2 = await openApp({ state: installed, height: 477 });
  try {
    await s2.page.locator(".topbar").waitFor();
    await s2.page.locator(".topbar button[aria-label='Settings']").click();
    await s2.page.locator(".settings-nav").waitFor();
    for (const section of ["general", "updates"]) {
      await s2.page.locator(`.settings-nav [data-section="${section}"]`).click();
      await pause(100);
      const over = await s2.app.execute(() => {
        const main = document.querySelector(".shell > main");
        const list = document.querySelector(".settings-nav");
        main.scrollTop = main.scrollHeight;
        return [list.getBoundingClientRect().top - main.getBoundingClientRect().top, main.clientHeight - list.offsetHeight];
      });
      assert.ok(over[1] >= 0, "the window has room for all of it");
      assert.ok(over[0] >= 0, `${section}: ${over[0]}px from the top`);
    }
  } finally {
    await s2.close();
  }
});

test("beside Settings' parts list, a long line in its column wraps, and the open part stays in the window", async () => {
  // 4.1.0's "Send usage data" sat loose under General's list, and its one-line description stretched the list's column
  // so far that the open part went off a 1460px window (a 4K screen at 150%).
  const s2 = await openApp({ state: installed, width: 1460, height: 900 });
  try {
    await s2.page.locator(".topbar button[aria-label='Settings']").click();
    await s2.page.locator('.settings-nav [data-section="general"]').click();
    await s2.page.locator(".settings-pane[data-side-mode] .settings-side-item").first().hover();
    await s2.page.locator(".settings-section[data-side-open]").waitFor();
    const [list, right] = await s2.app.execute(() => {
      const loose = document.createElement("p");
      loose.textContent = "A setting left loose in the pane, with a description far longer than the list is wide. ".repeat(4);
      document.querySelector(".settings-pane").append(loose);
      return [document.querySelector(".settings-side-list").getBoundingClientRect().width, document.querySelector(".settings-section[data-side-open]").getBoundingClientRect().right];
    });
    assert.ok(list <= 380, `the list ${list}px wide`);
    assert.ok(right <= 1460, `the open part ends at ${right}px`);
  } finally {
    await s2.close();
  }
});

test("Downloads, and every section of Settings", async () => {
  assert.equal(await open('button[aria-label="Downloads"]'), "page: Downloads");
  await everything("Downloads");
  assert.equal(await back(), "main");
  assert.equal(await open('button[aria-label="Settings"]'), "page: Settings");
  const sections = await app.execute(() => [...document.querySelectorAll('nav[aria-label="Settings sections"] button')].map((b) => b.innerText.trim()));
  for (const name of sections) {
    await open('nav[aria-label="Settings sections"] button', { text: name });
    // Collapse all sits over its section's row for a mouse; the d-pad folds each part by its heading instead.
    await everything(`Settings › ${name}`, ".settings-fold-all");
  }
});

test("tags open in a window of their own, which a controller gets all around, both tabs, ticks in and leaves", async () => {
  assert.equal(await open('button[aria-label="Settings"]'), "page: Settings");
  await open('nav[aria-label="Settings sections"] button', { text: "Library" });
  assert.equal(await open('section[aria-label="Tags"] button', { text: "Manage tags" }), "dialog: Manage tags");
  await everything("Manage tags › Your tags");
  await reach.pressOn(app, '[role="tab"]', "South", { text: "From the catalog" });
  await s.until(() => app.execute(() => Boolean(document.querySelector('[role="dialog"] .catalog-tag'))));
  await everything("Manage tags › From the catalog");
  const box = '[role="dialog"] .catalog-tag input';
  assert.equal(await app.execute((b) => document.querySelector(b).checked, box), true);
  assert.doesNotMatch(await reach.pressOn(app, box, "South"), /^not reached/);
  await s.until(() => app.execute((b) => !document.querySelector(b).checked, box));
  await reach.press(app, "South");
  await s.until(() => app.execute((b) => document.querySelector(b).checked, box));
  assert.equal(await back(), "page: Settings");
});

test("a controller rebinds a control with its own buttons", async () => {
  const binding = 'button[aria-label="Confirm / Select: controller"]';
  assert.equal(await open('button[aria-label="Settings"]'), "page: Settings");
  await open('nav[aria-label="Settings sections"] button', { text: "Controllers" });
  await open(binding);
  assert.equal(await app.execute((b) => document.querySelector(b).innerText, binding), "Press a button…");
  await reach.press(app, "West");
  assert.equal(await app.execute((b) => document.querySelector(b).innerText, binding), "X");
  // X is Confirm now: it rebinds it back to A.
  await app.execute((b) => document.querySelector(b).focus(), binding);
  await reach.press(app, "West");
  await reach.press(app, "South");
  assert.equal(await app.execute((b) => document.querySelector(b).innerText, binding), "A");
  // Swap A and B, with the controller: A swaps them, and then it's B that confirms, so B swaps them back.
  const cells = () => app.execute(() => ["Confirm / Select", "Cancel / Back"].map((a) => document.querySelector(`button[aria-label="${a}: controller"]`).innerText));
  await app.execute(() => [...document.querySelectorAll(".controls label.toggle")].find((l) => l.innerText.startsWith("Swap ")).querySelector("input").focus());
  await reach.press(app, "South");
  await s.until(async () => (await cells()).join() === "B,A");
  await reach.press(app, "East");
  await s.until(async () => (await cells()).join() === "A,B");
});

test("Settings turns off closing a game with Start + Select, and chooses other buttons for it", async () => {
  const s2 = await openApp({ state: installed });
  const { page: p } = s2;
  const last = () => p.evaluate(() => window.__calls.filter((c) => c.cmd === "close_combo").at(-1)?.args);
  try {
    // On from the start.
    await s2.until(async () => (await last())?.on === true);
    await p.locator(".topbar button[aria-label='Settings']").click();
    await p.locator(".settings-nav button", { hasText: "Controllers" }).first().click();
    const toggle = p.locator(".controls label.toggle", { hasText: "Close a game" }).locator("input");
    const buttons = p.locator(".controls .close-combo select");
    const saved = () => p.evaluate(() => window.__calls.filter((c) => c.cmd === "write_state" && c.args.name === "settings").at(-1)?.args.value);
    assert.equal(await toggle.isChecked(), true);
    assert.equal(await buttons.inputValue(), "Start+Select");
    // Other buttons: the sticks pressed in.
    await buttons.selectOption("LeftThumb+RightThumb");
    await s2.until(async () => (await last())?.buttons?.join() === "LeftThumb,RightThumb");
    assert.deepEqual((await saved()).closeCombo, ["LeftThumb", "RightThumb"]);
    await toggle.uncheck();
    await s2.until(async () => (await last())?.on === false);
    assert.equal((await saved()).closeComboOff, true);
    assert.equal(await buttons.isDisabled(), true);
  } finally {
    await s2.close();
  }
});

test("Advanced Settings takes a GitLab token, keeps it in the keychain, and shows what it allows", async () => {
  const s2 = await openApp({ state: installed });
  const { page: p } = s2;
  try {
    await p.locator(".topbar button[aria-label='Settings']").click();
    await p.locator('.settings-nav [data-section="advanced"]').click();
    const setting = p.locator('section[aria-label="GitLab token"]');
    await setting.waitFor();
    // Without one, the mock allows fewer requests, and says how many are left.
    await setting.getByText(/499 of 500 requests left/).waitFor();
    await setting.locator('input[type="password"]').fill("glpat-test");
    await setting.getByRole("button", { name: "Save token" }).click();
    await setting.getByText("Saved. Requests to GitLab use your token now.").waitFor();
    // The token was kept in the keychain, not in settings.json: with every host's, under its own host.
    assert.deepEqual(
      await p.evaluate(() => window.__calls.find((c) => c.cmd === "secret_set")?.args),
      { key: "repositoryTokens", value: JSON.stringify({ "gitlab.com": "glpat-test" }) },
    );
    // It went with the request that checked it, and the mock's higher limit shows.
    assert.ok(s2.api.gitlabRequests().some((r) => r.path === "/gitlab/user" && r.token === "glpat-test"));
    await setting.getByText(/1,999 of 2,000 requests left/).waitFor();
  } finally {
    await s2.close();
  }
});

test("A on a dropdown on a page opens its options, and B closes them without going back a page", async () => {
  assert.equal(await open('button[aria-label="Settings"]'), "page: Settings");
  await open('nav[aria-label="Settings sections"] button', { text: "General" });
  assert.doesNotMatch(await reach.pressOn(app, ".settings-pane select", "South"), /^not reached/);
  assert.ok((await page.locator(".select-picker").count()) > 0, "A opens the list");
  await reach.press(app, "East");
  assert.ok(!(await page.locator(".select-picker").count()), "B closes the list");
  assert.equal(await where(), "page: Settings", "and the page stays");
  assert.match(await reach.focused(app), /^select /);
});

test("the Quiver Launcher 3 banner is a line, and its button opens Settings on bringing the library over", async () => {
  const root = "/home/player/Downloads/QuiverLauncher3";
  const v3Library = { folder: root, apps: [{ name: "Test Port", provider: "github", repository: "quiver/test-port", dir: `${root}/Apps/TestPort` }, { name: "Other Port", provider: "github", repository: "quiver/other-port" }] };
  const s2 = await openApp({ state: { settings: { setupDone: true, launched: true }, v3Library } });
  try {
    const { page: p } = s2;
    const banner = p.locator(".old-library-notice");
    assert.equal(await banner.locator("p").innerText(), "Bring your 2 apps over from Quiver Launcher 3?");
    assert.equal(await banner.getByRole("button").count(), 2, "Open Settings and Not now, nothing more");
    await banner.getByRole("button", { name: "Open Settings" }).click();
    const section = p.getByRole("region", { name: "Quiver Launcher 3" });
    await section.getByText(`Found in ${root}. This comes over:`).waitFor();
    await s2.until(() => p.evaluate(() => document.activeElement?.textContent === "Add 2 apps"));
    assert.equal(await p.locator(".old-library-notice").count(), 0, "answered: the banner's gone");
    await section.getByRole("button", { name: "Add 2 apps" }).click();
    await section.getByText(/Your apps are in your library/).waitFor();
    assert.deepEqual(s2.errors, []);
  } finally {
    await s2.close();
  }
});

test("nothing in a section spills past its box's right edge, in a narrow window, a mid-size one and on a phone", async () => {
  // Below the width where a part's settings open beside the list: Library look's and Library cards look's options were
  // the box's whole width plus the settings' indent, so they reached past its edge; a dropdown, as wide as its longest
  // choice, did on a phone.
  for (const width of [360, 900, 1280]) {
    const s2 = await openApp({ width, height: 800 });
    const { page: p } = s2;
    try {
      await p.locator(".topbar button[aria-label='Settings']").click();
      await p.locator(".settings-nav").waitFor();
      const sections = await p.locator(".settings-nav [data-section]").evaluateAll((bs) => bs.map((b) => b.getAttribute("data-section")));
      for (const key of sections) {
        const backLink = p.locator(".settings-page > .back-link");
        if (await backLink.count()) await backLink.click();
        await p.locator(`.settings-nav [data-section="${key}"]`).click();
        await p.locator(".settings-pane").waitFor();
        // Every part open.
        await p.evaluate(() => { for (const h of document.querySelectorAll('.settings-section[data-folded="true"] > h3[role="button"]')) h.click(); });
        await pause(400);
        const spilled = await p.evaluate(() => {
          const out = [];
          for (const box of document.querySelectorAll(".settings-pane > .settings-section")) {
            const edge = box.getBoundingClientRect().right;
            for (const el of box.querySelectorAll("*")) {
              const r = el.getBoundingClientRect();
              if (!r.width || r.right <= edge + 1) continue;
              // Not what something it's in cuts off (a scrolling row of cards).
              let cut = false;
              for (let a = el.parentElement; a && a !== box; a = a.parentElement) if (getComputedStyle(a).overflowX !== "visible" && a.getBoundingClientRect().right <= edge + 1) cut = true;
              if (!cut) out.push(`${box.getAttribute("aria-label")}: ${el.tagName.toLowerCase()}.${[...el.classList].join(".")} by ${Math.round(r.right - edge)}px`);
            }
          }
          return out;
        });
        assert.deepEqual(spilled, [], `${key} at ${width}px`);
      }
      assert.deepEqual(s2.errors, []);
    } finally {
      await s2.close();
    }
  }
});
