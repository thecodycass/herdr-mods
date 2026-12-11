import { test } from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { watchable, parents, terminalOf, shownTab } from "../mods/playwright-live/watch/watcher.js";
import { Machine, watcherCommand, jpegSize } from "../mods/playwright-live/watch/relay.js";
import { agentCount, ageText, cards, fit, machinesOf, problems } from "../mods/playwright-live/browsers.js";

const PS = `
    1     0 /sbin/init
  500     1 node /home/dev/.local/bin/claude
  600   500 node /home/dev/.npm/_npx/abc/node_modules/.bin/playwright-mcp --browser chromium
  700   600 /home/dev/.cache/ms-playwright/chromium-1254/chrome-linux64/chrome --disable-sync --headless --user-data-dir=/home/dev/.cache/ms-playwright-mcp/mcp-chrome-1 --remote-debugging-pipe --remote-debugging-port=0 about:blank
  701   700 /home/dev/.cache/ms-playwright/chromium-1254/chrome-linux64/chrome --type=renderer --user-data-dir=/home/dev/.cache/ms-playwright-mcp/mcp-chrome-1 --remote-debugging-port=0
  800   600 /home/dev/.cache/ms-playwright/chromium-1254/chrome-linux64/chrome --headless --user-data-dir=/tmp/other --remote-debugging-pipe about:blank
  900   500 hc run --bg -- /home/dev/.cache/ms-playwright/chromium-1254/chrome-linux64/chrome --user-data-dir=/tmp/x --remote-debugging-port=0
  950   500 /Applications/Google Chrome for Testing.app/Contents/MacOS/Google Chrome for Testing --headless --user-data-dir=/tmp/mac --remote-debugging-port=0`;

test("only a browser's main process with a debugging port can be watched", () => {
  assert.deepEqual(watchable(PS), [{ pid: 700, dir: "/home/dev/.cache/ms-playwright-mcp/mcp-chrome-1" }, { pid: 950, dir: "/tmp/mac" }]);
});

test("a browser belongs to the Herdr terminal its nearest parent with HC_TERMINAL_ID runs in", () => {
  const env = { 700: "PATH=/bin\0HOME=/home/dev", 600: "HOME=/home/dev\0HC_TERMINAL_ID=t3j\0HC_SCOPE=x", 500: "HC_TERMINAL_ID=t2v" };
  assert.equal(terminalOf(700, parents(PS), p => env[p] ?? null), "t3j");
  assert.equal(terminalOf(700, parents(PS), () => null), null);
  assert.equal(terminalOf(700, parents(PS), p => (p === 600 ? "ps eww: node x HC_TERMINAL_ID=t9 PATH=/bin" : null)), "t9", "macOS's ps eww format");
});

test("the tab shown is the first page in Chrome's list, never DevTools", () => {
  assert.equal(shownTab([{ type: "page", url: "devtools://x", id: 1 }, { type: "iframe", url: "a", id: 2 }, { type: "page", url: "http://127.0.0.1:3000/cart", id: 3 }]).id, 3);
  assert.equal(shownTab([{ type: "service_worker", url: "x" }]), null);
});

test("the watcher runs over ssh in a login shell, or here with this node", () => {
  assert.deepEqual(watcherCommand("devbox"), ["ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=10", "-o", "ServerAliveInterval=15", "devbox", "bash -lc 'exec node --input-type=module - --watch'"]]);
  assert.deepEqual(watcherCommand("local"), [process.execPath, ["--input-type=module", "-", "--watch"]]);
});

test("the relay saves each new picture under a new name and lists the browsers with them", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "frames-"));
  const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), stdin: Object.assign(new EventEmitter(), { end: () => {} }), kill: () => {} });
  let changes = 0, started, clock = 5000;
  const m = new Machine("devbox", dir, () => changes++, { start: (cmd, args) => { started = [cmd, args]; return child; }, now: () => clock });
  assert.equal(started[0], "ssh");
  const send = o => child.stdout.emit("data", JSON.stringify(o) + "\n");
  send({ type: "frame", pid: 700, jpeg: Buffer.from("one").toString("base64") });
  child.stdout.emit("data", JSON.stringify({ type: "browsers", list: [{ pid: 700, terminal: "t3j", url: "http://x", tabs: 1 }] }).slice(0, 20));   // half a line
  child.stdout.emit("data", JSON.stringify({ type: "browsers", list: [{ pid: 700, terminal: "t3j", url: "http://x", tabs: 1 }] }).slice(20) + "\n");
  assert.deepEqual(m.state, { ok: true, error: null, browsers: [{ pid: 700, terminal: "t3j", url: "http://x", tabs: 1, frame: "devbox-700-1.jpg", frameAt: 5000, size: null }] });
  assert.equal(fs.readFileSync(path.join(dir, "devbox-700-1.jpg"), "utf8"), "one");
  clock = 8000;
  send({ type: "browsers", list: [{ pid: 700, terminal: "t3j", url: "http://x", tabs: 1 }] });
  assert.equal(m.state.browsers[0].frameAt, 8000, "an unchanged picture still counts as just taken");
  send({ type: "browsers", list: [{ pid: 700, terminal: "t3j", url: "http://x", tabs: 1, error: "timed out" }] });
  assert.equal(m.state.browsers[0].frameAt, 8000, "a failed picture doesn't");
  send({ type: "frame", pid: 700, jpeg: Buffer.from("two").toString("base64") });
  send({ type: "browsers", list: [] });
  assert.deepEqual(m.state.browsers, []);
  assert.ok(changes >= 3);
  child.stderr.emit("data", "ssh: connect to host devbox port 22: Connection refused\n");
  m.stop();
  child.emit("close", 255);
  assert.equal(m.state.ok, true, "a stopped machine isn't reported as broken");
});

test("cards are named after the agent's terminal, with its machine and how fresh the picture is", () => {
  const state = { machines: { devbox: { ok: true, browsers: [{ pid: 700, terminal: "t3j", url: "http://127.0.0.1:3000/cart", tabs: 2, frame: "devbox-700-4.jpg", frameAt: 9000 }, { pid: 800, terminal: null }] },
    local: { ok: false, error: "node: command not found", browsers: [] } } };
  const terms = [{ address: "devbox/t3j", name: "ui-tester", where: "shop / 2" }, { address: "t1f" }];
  const [a, b] = cards(state, terms, 12000);
  assert.deepEqual(a, { key: "devbox-700", machine: "devbox", address: "devbox/t3j", name: "ui-tester", where: "shop / 2", url: "http://127.0.0.1:3000/cart", title: "", tabs: 2, frame: "devbox-700-4.jpg", size: null, error: null, age: 3 });
  assert.equal(b.name, "Unknown agent");
  assert.deepEqual(problems(state), [{ machine: "local", error: "node: command not found" }]);
  assert.deepEqual(machinesOf(terms), ["devbox", "local"]);
  assert.deepEqual([null, 1, 30, 150].map(ageText), ["no picture yet", "live", "30s ago", "3m ago"]);
});

test("pictures keep their shape: as wide as the panel, or as tall as allowed", () => {
  // A real JPEG's header: 1280 x 720.
  const jpeg = Buffer.from("ffd8ffe000104a46494600010100000100010000ffc0001108" + "02d0" + "0500" + "03012200021101031101", "hex");
  assert.deepEqual(jpegSize(jpeg), { width: 1280, height: 720 });
  assert.equal(jpegSize(Buffer.from("not a jpeg")), null);
  assert.deepEqual(fit({ width: 1280, height: 720 }, 400, 420), { width: 400, height: 225 });
  assert.deepEqual(fit({ width: 1280, height: 720 }, 1600, 450), { width: 800, height: 450 });
  assert.deepEqual(fit(null, 320, 420), { width: 320, height: 180 });
});

test("the button counts agents, not browsers: two browsers in one terminal are one agent", () => {
  const state = { machines: { devbox: { ok: true, browsers: [{ pid: 700, terminal: "t3j" }, { pid: 710, terminal: "t3j" }, { pid: 800, terminal: null }] },
    local: { ok: true, browsers: [{ pid: 900, terminal: "t3j" }] } } };
  assert.equal(agentCount(state), 3);
  assert.equal(agentCount(null), 0);
});

test("while the panel is closed the watcher only counts, and it starts again with pictures when it opens", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "frames-"));
  const fake = () => Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter(), stdin: Object.assign(new EventEmitter(), { end: () => {} }), kill() { this.killed = true; } });
  const started = [], children = [];
  const m = new Machine("devbox", dir, () => {}, { pictures: false, start: (cmd, args) => { started.push(args.at(-1)); const c = fake(); children.push(c); return c; } });
  assert.match(started[0], /--watch --count'$/);
  m.setPictures(true);
  assert.match(started[1], /--watch'$/);
  assert.ok(children[0].killed);
  children[0].stdout.emit("data", JSON.stringify({ type: "browsers", list: [{ pid: 1 }] }) + "\n");
  children[0].emit("close", null);
  assert.equal(m.state.ok, false, "the old watcher's last words and exit are ignored");
  assert.equal(m.state.error, null);
  m.setPictures(true);
  assert.equal(started.length, 2, "no restart when nothing changed");
  m.stop();
});
