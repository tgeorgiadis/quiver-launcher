/**
 * Bulk Add to Steam on Windows in the real app, against a Steam folder of the test's own (QUIVER_STEAM_ROOT, which
 * makes Quiver look nowhere else) holding 60 of the "player's" shortcuts, and a fake Steam (a copy of PING.EXE named
 * quivertest-steam.exe, which QUIVER_STEAM_PROCESS makes the only Steam Quiver looks for). The real Steam can stay open.
 *
 * 1. Steam closed: 10/20/50/100/200 games at once, timed; all written, the 60 others kept, at most 5 backups.
 * 2. Steam open: 50 games; no waiting copy of Quiver is started (no --add-to-steam process), Steam's file is left
 *    alone, and once Steam closes this Quiver writes them all.
 * 3. Steam open, Quiver closed before Steam: nothing of Quiver's keeps running (its program can be replaced); the
 *    next start writes what was queued once Steam is closed.
 *
 * TEMPORARY on this branch, removed before merge. From e2e/tmp-bulk-steam: node --test --test-concurrency=1 bulk-steam-windows.test.js
 */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawn } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { launch } from "./session-bin.js";
import { startMockApi } from "../mock-api.js";

const SIZES = (process.env.SIZES ?? "10,20,50,100,200").split(",").map(Number);
const OTHERS = 60;
// The test's Steam, under a name of its own (QUIVER_STEAM_PROCESS), so the computer's real Steam can stay open.
const STEAM = "quivertest-steam.exe";
const env = (root) => ({ QUIVER_STEAM_ROOT: root, QUIVER_STEAM_PROCESS: STEAM });

function parse(buf) {
  let at = 0;
  const cstr = () => { const end = buf.indexOf(0, at); const s = buf.toString("utf8", at, end); at = end + 1; return s; };
  const map = () => {
    const out = [];
    for (;;) {
      const type = buf[at++];
      if (type === 8) return out;
      const key = cstr();
      if (type === 0) out.push([key, map()]);
      else if (type === 1) out.push([key, cstr()]);
      else if (type === 2) { out.push([key, buf.readUInt32LE(at)]); at += 4; }
      else throw new Error(`type ${type}`);
    }
  };
  return map();
}
function write(root) {
  const parts = [];
  const map = (m) => {
    for (const [k, v] of m) {
      if (Array.isArray(v)) { parts.push(Buffer.from([0]), Buffer.from(k + "\0")); map(v); }
      else if (typeof v === "string") parts.push(Buffer.from([1]), Buffer.from(k + "\0"), Buffer.from(v + "\0"));
      else { const b = Buffer.alloc(4); b.writeUInt32LE(v); parts.push(Buffer.from([2]), Buffer.from(k + "\0"), b); }
    }
    parts.push(Buffer.from([8]));
  };
  map(root);
  return Buffer.concat(parts);
}
const get = (m, key) => m.find(([k]) => k.toLowerCase() === key.toLowerCase())?.[1];
const names = (file) => get(parse(readFileSync(file)), "shortcuts").map(([, m]) => get(m, "appname"));
const ours = (file) => names(file).filter((a) => a.startsWith("Bulk Game")).length;

/** Quiver processes running the test's build: all, and those waiting with --add-to-steam. */
function quivers() {
  // Only the test's build: the player's own Quiver may be running too.
  const out = execFileSync("powershell", ["-NoProfile", "-Command", "Get-CimInstance Win32_Process -Filter \"Name='quiver-launcher.exe'\" | ForEach-Object { $_.ExecutablePath + '|' + $_.CommandLine }"], { encoding: "utf8" });
  const mine = (process.env.QUIVER_BINARY ?? "").toLowerCase();
  const lines = out.split(/\r?\n/).filter((l) => l.trim() && l.split("|")[0].toLowerCase() === mine);
  return { all: lines.length, waiting: lines.filter((l) => l.includes("--add-to-steam")).length };
}
function realSteamRunning() {
  return execFileSync("tasklist", ["/FI", "IMAGENAME eq steam.exe", "/NH"], { encoding: "utf8" }).toLowerCase().includes("steam.exe");
}
function fakeSteam() {
  const dir = mkdtempSync(join(tmpdir(), "fakesteam-"));
  copyFileSync("C:\\Windows\\System32\\PING.EXE", join(dir, STEAM));
  return spawn(join(dir, STEAM), ["-n", "3600", "127.0.0.1"], { stdio: "ignore" });
}

let api, art, artBase;
before(async () => {
  assert.ok(process.env.QUIVER_BINARY, "set QUIVER_BINARY to the test build");
  api = await startMockApi();
  // Quiver's own Steam artwork, from the repo: real-sized pictures.
  const src = join(import.meta.dirname, "../../apps/launcher/src-tauri");
  const files = Object.fromEntries(["header", "capsule", "hero", "logo"].map((n) => [n, readFileSync(join(src, "steam-art", `${n}.png`))]));
  files.icon = readFileSync(join(src, "icons", "128x128@2x.png"));
  art = createServer((req, res) => {
    const name = req.url.split("/")[1];
    setTimeout(() => { res.writeHead(200, { "Content-Type": "image/png" }); res.end(files[name]); }, 100);
  });
  await new Promise((r) => art.listen(0, "127.0.0.1", r));
  artBase = `http://127.0.0.1:${art.address().port}`;
});
after(() => { api?.close(); art?.close(); });

function setUp(n) {
  const h = mkdtempSync(join(tmpdir(), "qbulk-"));
  const steam = join(h, "Steam");
  const config = join(steam, "userdata", "12345", "config");
  mkdirSync(config, { recursive: true });
  mkdirSync(join(steam, "config"), { recursive: true });
  writeFileSync(join(steam, "config", "config.vdf"), `"InstallConfigStore"\n{\n\t"Software"\n\t{\n\t\t"CompatToolMapping"\n\t\t{\n\t\t}\n\t}\n}\n`);
  const others = Array.from({ length: OTHERS }, (_, i) => [String(i), [["appid", 1000 + i], ["appname", `Player's game ${i}`], ["exe", `C:\\games\\${i}.exe`], ["StartDir", "C:\\games"], ["LaunchOptions", ""]]]);
  writeFileSync(join(config, "shortcuts.vdf"), write([["shortcuts", others]]));
  const requests = Array.from({ length: n }, (_, i) => {
    const dir = join(h, "games", `game-${i}`);
    mkdirSync(dir, { recursive: true });
    const program = join(dir, "game.exe");
    writeFileSync(program, "MZ");
    const pic = (slot) => `${artBase}/${slot}/${i}`;
    return {
      id: `entry_game-${i}`, name: `Bulk Game ${i}`, folder: `game-${i}`, dir, preferred: [], wine: false, program, launch: {},
      art: { icon: pic("icon"), header: pic("header"), capsule: pic("capsule"), hero: pic("hero"), logo: pic("logo") },
    };
  });
  return { h, steam, vdf: join(config, "shortcuts.vdf"), config, requests };
}
// A big batch takes longer than WebDriver's 30 s script limit.
const addAll = async (s, requests, bypass = false) => (await s.app.setTimeout({ script: 30 * 60_000 }), s.app.executeAsync(
    (requests, bypass, done) => window.__TAURI_INTERNALS__.invoke("add_selected_to_steam", { requests, bypass }).then(done, (e) => done("ERROR " + e)),
    requests,
    bypass,
  ));
async function until(check, ms, what) {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await check()) return; await new Promise((r) => setTimeout(r, 500)); }
  throw new Error(`timed out: ${what}`);
}
const results = [];
after(() => console.log("\nRESULTS\n" + results.map((r) => JSON.stringify(r)).join("\n")));

for (const n of SIZES) {
  test(`Steam closed: ${n} games at once`, { timeout: 30 * 60_000 }, async () => {
    const o = setUp(n);
    const s = await launch({ env: env(o.steam) });
    try {
      const start = Date.now();
      const message = await addAll(s, o.requests);
      const seconds = (Date.now() - start) / 1000;
      const backups = readdirSync(o.config).filter((f) => f.includes(".quiver-backup-")).length;
      const grid = existsSync(join(o.config, "grid")) ? readdirSync(join(o.config, "grid")).length : 0;
      results.push({ case: "closed", n, seconds, ours: ours(o.vdf), others: names(o.vdf).length - ours(o.vdf), backups, grid, message: message.slice(0, 160) });
      assert.equal(ours(o.vdf), n, message);
      assert.equal(names(o.vdf).length - n, OTHERS);
      assert.ok(backups <= 5);
      assert.equal(grid, n * 5);
    } finally {
      await s.close();
    }
  });
}

test("Steam open: 50 games wait inside Quiver, with no waiting copy", { timeout: 15 * 60_000 }, async () => {
  const o = setUp(50);
  let steam = fakeSteam();
  const s = await launch({ env: env(o.steam) });
  try {
    const before = readFileSync(o.vdf);
    const message = await addAll(s, o.requests);
    await new Promise((r) => setTimeout(r, 2000));
    const running = quivers();
    const queued = readdirSync(s.data).filter((f) => f.startsWith("steam-") && f.endsWith(".json"));
    results.push({ case: "open", n: 50, message, quivers: running, queued });
    assert.match(message, /will be added after Steam is restarted/);
    assert.equal(running.waiting, 0, "no --add-to-steam copy");
    assert.equal(queued.length, 1);
    assert.deepEqual(readFileSync(o.vdf), before, "left alone while Steam is open");
    steam.kill();
    steam = null;
    const closed = Date.now();
    await until(() => ours(o.vdf) === 50, 60_000, "Quiver wrote them once Steam closed");
    results.push({ case: "open", writtenAfterClose: (Date.now() - closed) / 1000, others: names(o.vdf).length - 50 });
    assert.equal(names(o.vdf).length, OTHERS + 50);
    await until(() => readdirSync(s.data).every((f) => !(f.startsWith("steam-") && f.endsWith(".json"))), 10_000, "queue file removed");
  } finally {
    steam?.kill();
    await s.close();
  }
});

test("Steam open, Quiver closed first: nothing keeps running, the next start writes them", { timeout: 15 * 60_000 }, async () => {
  const o = setUp(20);
  let steam = fakeSteam();
  const data = mkdtempSync(join(tmpdir(), "quiver-data-"));
  const s = await launch({ data, env: env(o.steam) });
  let message;
  try {
    message = await addAll(s, o.requests);
  } finally {
    await s.close();
  }
  await new Promise((r) => setTimeout(r, 3000));
  const left = quivers();
  results.push({ case: "restart", message, quiversAfterClose: left });
  assert.equal(left.all, 0, "no Quiver process left holding its program");
  steam.kill();
  steam = null;
  await new Promise((r) => setTimeout(r, 2000));
  assert.equal(ours(o.vdf), 0, "nothing written while Quiver was closed");
  const s2 = await launch({ data, env: env(o.steam) });
  try {
    const start = Date.now();
    await until(() => ours(o.vdf) === 20, 60_000, "the next start wrote the queued shortcuts");
    results.push({ case: "restart", writtenAfterStart: (Date.now() - start) / 1000, others: names(o.vdf).length - 20 });
    assert.equal(names(o.vdf).length, OTHERS + 20);
  } finally {
    steam?.kill();
    await s2.close();
  }
});
