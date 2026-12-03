/**
 * The stylesheets kept clear of the selectors that have a webview restyle the whole page as the focus or the pointer
 * moves: each has made a controller's and the keys' steps through a large library slow at least once. What each rule
 * is for, and how to measure a change, is in docs/ui-performance.md; e2e/perf.test.js counts the restyles in a real
 * browser.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const SHEETS = ["app.css", "base.css", "discussions.css", "../../../packages/ui/src/catalog.css", "../../../packages/ui/src/controls.css"];

/** Every selector of every rule in a stylesheet (a list's, each on its own), with the line its rule starts on. */
export function selectorsOf(css: string) {
  // Comments and strings blanked, their line breaks kept, so braces and commas in them aren't taken for the sheet's.
  const blank = (text: string) => text.replace(/[^\n]/g, " ");
  const plain = css.replace(/\/\*[\s\S]*?\*\//g, blank);
  const bare = plain.replace(/"(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'/g, blank);
  const found: { selector: string; line: number }[] = [];
  let start = 0;
  for (let i = 0; i < bare.length; i++) {
    const c = bare[i];
    if (c === ";" || c === "}") start = i + 1;
    if (c !== "{") continue;
    const prelude = bare.slice(start, i);
    const lead = prelude.length - prelude.trimStart().length;
    const line = bare.slice(0, start + lead).split("\n").length;
    start = i + 1;
    // Not an at-rule's (@media, @keyframes…) nor a keyframe's (from, to, 50%).
    if (/^\s*(@|from\b|to\b|[\d.]+%)/.test(prelude)) continue;
    for (const selector of splitTop(plain.slice(i - prelude.length, i), ",")) if (selector.trim()) found.push({ selector: selector.trim().replace(/\s+/g, " "), line });
  }
  return found;
}

/** Split on a separator outside any brackets. */
function splitTop(text: string, separator: string) {
  const parts: string[] = [];
  let depth = 0;
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === "(" || text[i] === "[") depth++;
    else if (text[i] === ")" || text[i] === "]") depth--;
    else if (text[i] === separator && depth === 0) (parts.push(text.slice(from, i)), (from = i + 1));
  }
  parts.push(text.slice(from));
  return parts;
}

/** What's inside each `name(` … `)` of a selector, nested ones too. */
function inside(selector: string, name: string) {
  const found: string[] = [];
  for (let at = selector.indexOf(name + "("); at !== -1; at = selector.indexOf(name + "(", at + 1)) {
    let depth = 0;
    for (let i = at + name.length; i < selector.length; i++) {
      if (selector[i] === "(") depth++;
      else if (selector[i] === ")" && --depth === 0) {
        found.push(selector.slice(at + name.length + 1, i));
        break;
      }
    }
  }
  return found;
}

/** A selector's compounds, left to right: what's between its combinators (a space, >, +, ~). */
function compounds(selector: string) {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const c of selector) {
    if (c === "(" || c === "[") depth++;
    else if (c === ")" || c === "]") depth--;
    if (depth === 0 && /[\s>+~]/.test(c)) {
      if (current) parts.push(current);
      current = "";
    } else current += c;
  }
  if (current) parts.push(current);
  return parts;
}

/** Whether a compound names a class, an id or a tag the browser can find its elements by; what's in :not() doesn't count. */
function named(compound: string) {
  let rest = compound;
  for (const not of inside(compound, ":not")) rest = rest.replace(`:not(${not})`, "");
  // Pseudo-elements (::before) style their element, which the rest names or doesn't.
  rest = rest.replace(/::[\w-]+(\([^)]*\))?/g, "");
  return /[.#][\w-]/.test(rest) || /(^|[(,\s])[a-z][\w-]*/.test(rest.replace(/\[[^\]]*\]/g, "").replace(/:[\w-]+/g, ""));
}

const STATE = /:(hover|focus|focus-visible|focus-within|active)\b/;
/** A flag on the page's root that changes as the launcher is used (not its theme, set once). */
const ROOT_FLAG = /^(:where\()?(:root|html)[^\s>+~]*\[data-(?!theme)/;

/**
 * Selectors already there with a pointer's state inside :has(), on Settings and the account's cloud saves, where few
 * elements are on the page. Not to be added to: take one off as its rule goes.
 */
const KNOWN_STATE_IN_HAS = [
  ".cloud-app:has(> .cloud-app-row:hover)",
  ":is(.settings-pane, .settings-search-group, .settings-section) > :is(.toggle, .ql-field):has(+ p.muted:hover)",
  ":has(+ p.muted:hover)",
];

const all = SHEETS.flatMap((file) => selectorsOf(readFileSync(resolve(import.meta.dirname, file), "utf8")).map((s) => ({ ...s, file: file.split("/").at(-1)! })));
const at = (s: { file: string; line: number; selector: string }) => `${s.file}:${s.line}  ${s.selector}`;

describe("selectorsOf", () => {
  it("reads each selector of a list, in at-rules too, past comments and strings", () => {
    const css = `/* a { */ .a, .b:is(.c, .d) > e { content: "}{,"; }\n@media (width > 1px) {\n  .f:has(> .g) .h { color: red; }\n}\n@keyframes k { from { top: 0 } 50% { top: 1px } }`;
    expect(selectorsOf(css)).toEqual([
      { selector: ".a", line: 1 },
      { selector: ".b:is(.c, .d) > e", line: 1 },
      { selector: ".f:has(> .g) .h", line: 3 },
    ]);
  });
});

describe("the stylesheets", () => {
  it("found the launcher's rules", () => {
    expect(all.length).toBeGreaterThan(2000);
  });

  it("never put a pointer's or the focus's state inside :has()", () => {
    // :has(:focus-visible), :has(:hover)…: as the focus or pointer moves, the webview looks again at every ancestor
    // with a :has() rule of its own (the shell, main, the body), and restyles what those rules could reach.
    // In its place: [data-focus] and [data-focus="keys"] on the card (spatial.ts's markCard), :focus-within, or a sibling.
    const bad = all.filter((s) => inside(s.selector, ":has").some((inner) => STATE.test(inner)) && !KNOWN_STATE_IN_HAS.some((known) => s.selector.includes(known)));
    expect(bad.map(at)).toEqual([]);
  });

  it("end on a class, an id or a tag after a :has()", () => {
    // `.card:has(.x) .cover > :first-child`: the webview keeps one list for all such rules of what to restyle when any
    // :has() may match anew, and a rule ending on nothing it can look up puts everything on it.
    const bad = all.filter((s) => {
      const parts = compounds(s.selector);
      return parts.slice(0, -1).some((part) => part.includes(":has(")) && !named(parts.at(-1)!);
    });
    expect(bad.map(at)).toEqual([]);
  });

  it("end on a class, an id or a tag after a flag on the page's root", () => {
    // `:root[data-navigating] .card :hover`: the flag turning on or off restyles every element the rule's end could be.
    const bad = all.filter((s) => {
      const parts = compounds(s.selector);
      return parts.length > 1 && ROOT_FLAG.test(parts[0]) && !named(parts.at(-1)!);
    });
    expect(bad.map(at)).toEqual([]);
  });
});
