// @vitest-environment jsdom
import { beforeEach, expect, test, vi } from "vitest";
import { everywhere } from "./spatial";

vi.mock("@tauri-apps/api/event", () => ({ listen: vi.fn() }));
vi.mock("./native", () => ({ native: {} }));

const BUTTONS = "button:not(:disabled), a[href], [tabindex]:not([tabindex='-1']), .clip-fold";

beforeEach(() => {
  document.body.innerHTML = `<main><button id="a">A</button><div><button id="b">B</button></div><span id="s">text</span></main>`;
});

const ids = (selector: string) => everywhere(selector).map((el) => el.id);

test("a lookup over the document is kept while the page is as it was", () => {
  const first = everywhere(BUTTONS);
  expect(first.map((el) => el.id)).toEqual(["a", "b"]);
  // What a step changes: the focus's mark, a class that's none of the lookups', a text.
  document.getElementById("a")!.setAttribute("data-focus", "keys");
  document.getElementById("b")!.classList.add("active");
  document.getElementById("s")!.firstChild!.nodeValue = "other text";
  expect(everywhere(BUTTONS)).toBe(first);
});

test("an element added or taken away is in the next lookup at once, before the browser has told the observer", () => {
  expect(ids(BUTTONS)).toEqual(["a", "b"]);
  const added = Object.assign(document.createElement("button"), { id: "c" });
  document.querySelector("div")!.append(added);
  expect(ids(BUTTONS)).toEqual(["a", "b", "c"]);
  document.getElementById("a")!.remove();
  expect(ids(BUTTONS)).toEqual(["b", "c"]);
});

test("an attribute the lookups go by changing is seen at once: disabled, tabindex, href, role and a watched class", () => {
  expect(ids(BUTTONS)).toEqual(["a", "b"]);
  (document.getElementById("a") as HTMLButtonElement).disabled = true;
  expect(ids(BUTTONS)).toEqual(["b"]);
  document.getElementById("s")!.tabIndex = 0;
  expect(ids(BUTTONS)).toEqual(["b", "s"]);
  document.getElementById("s")!.tabIndex = -1;
  expect(ids(BUTTONS)).toEqual(["b"]);
  document.getElementById("s")!.classList.add("clip-fold");
  expect(ids(BUTTONS)).toEqual(["b", "s"]);
  document.getElementById("s")!.classList.remove("clip-fold");
  expect(ids(BUTTONS)).toEqual(["b"]);
  expect(ids('[role="dialog"]')).toEqual([]);
  document.getElementById("s")!.setAttribute("role", "dialog");
  expect(ids('[role="dialog"]')).toEqual(["s"]);
});

test("a change seen by the observer's own callback, a moment later, clears what was kept too", async () => {
  const first = everywhere(BUTTONS);
  document.querySelector("div")!.append(Object.assign(document.createElement("button"), { id: "d" }));
  await new Promise((r) => setTimeout(r));
  expect(everywhere(BUTTONS)).not.toBe(first);
  expect(ids(BUTTONS)).toEqual(["a", "b", "d"]);
});
