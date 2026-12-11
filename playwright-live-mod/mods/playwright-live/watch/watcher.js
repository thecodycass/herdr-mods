// Runs on a machine (piped to `node --input-type=module - --watch`, so it is one file with no
// imports of its own) and prints one JSON line per update about the Playwright browsers there:
//   { type: "browsers", list: [{ pid, terminal, url, title, tabs, error? }] }   every second
//   { type: "frame", pid, jpeg }                                                  when a picture changed
// With --count it only lists the browsers and the terminals they run in, every 2 seconds, without
// connecting to them or taking pictures: that's all the button's count needs while the panel is closed.
// It only reads: it takes pictures of each browser's tab over the debugging port the browser opened
// on 127.0.0.1 (Playwright MCP started with --remote-debugging-port=0), and never clicks or types.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";

// Browsers that can be watched, from `ps -ww -eo pid=,ppid=,args=`: Chrome's main process (no --type=)
// with a debugging port and its own profile folder, where Chrome writes the port it picked. The program
// itself must be Chrome, so a command that only mentions those flags (like `hc run … chrome …`) isn't one.
export function watchable(ps) {
  const out = [];
  for (const line of ps.split("\n")) {
    const m = line.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/);
    if (!m) continue;
    const args = m[3];
    if (!/--remote-debugging-port=/.test(args) || / --type=/.test(args)) continue;
    if (!/chrom|headless_shell/i.test(path.basename(args.split(" --")[0]))) continue;
    const dir = args.match(/--user-data-dir=(\S+)/)?.[1];
    if (dir) out.push({ pid: Number(m[1]), dir });
  }
  return out;
}

export const parents = ps => new Map(ps.split("\n").map(l => l.trim().match(/^(\d+)\s+(\d+)/)).filter(Boolean).map(m => [Number(m[1]), Number(m[2])]));

// The Herdr terminal a process runs under: HC_TERMINAL_ID, from it or the nearest parent that has it.
export function terminalOf(pid, up, envOf) {
  for (let p = pid, i = 0; p > 1 && i < 12; p = up.get(p), i++) {
    const id = envOf(p)?.match(/(?:^|\0|\s)HC_TERMINAL_ID=([^\0\s]+)/)?.[1];
    if (id) return id;
  }
  return null;
}

const envOf = pid => {
  try { return readFileSync(`/proc/${pid}/environ`, "utf8"); }   // Linux
  catch { try { return execFileSync("ps", ["eww", "-o", "command=", "-p", String(pid)], { encoding: "utf8" }); } catch { return null; } }   // macOS
};

// The tab to show: the first page in Chrome's list, which puts the one used last first.
export const shownTab = list => list.filter(t => t.type === "page" && !/^(devtools|chrome-extension):/.test(t.url))[0] ?? null;

async function watch(pictures) {
  const sockets = new Map(), last = new Map(), terminals = new Map();
  const say = o => { if (!process.stdout.write(JSON.stringify(o) + "\n")) {} };
  process.stdout.on("error", () => process.exit(0));   // the relay went away

  // One debugging connection per tab, kept open; a picture is one request on it.
  function socket(target) {
    let s = sockets.get(target.id);
    if (s) return s;
    const ws = new WebSocket(target.webSocketDebuggerUrl), waiting = new Map();
    let n = 0;
    s = { ws, ready: new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; }),
      ask: (method, params) => new Promise((ok, no) => { const id = ++n; waiting.set(id, { ok, no }); ws.send(JSON.stringify({ id, method, params })); setTimeout(() => { if (waiting.delete(id)) no(new Error("timed out")); }, 4000); }) };
    ws.onmessage = e => { const m = JSON.parse(e.data); const w = waiting.get(m.id); if (!w) return; waiting.delete(m.id); m.error ? w.no(new Error(m.error.message)) : w.ok(m.result); };
    ws.onclose = () => { sockets.delete(target.id); for (const w of waiting.values()) w.no(new Error("closed")); };
    sockets.set(target.id, s);
    return s;
  }

  for (;;) {
    const started = Date.now(), list = [], seen = new Set(), shown = new Set();
    let ps = "";
    try { ps = execFileSync("ps", ["-ww", "-eo", "pid=,ppid=,args="], { encoding: "utf8", maxBuffer: 64 << 20 }); } catch {}
    const up = parents(ps);
    for (const b of watchable(ps)) {
      seen.add(b.pid);
      if (!terminals.has(b.pid)) terminals.set(b.pid, terminalOf(b.pid, up, envOf));
      const entry = { pid: b.pid, terminal: terminals.get(b.pid) };
      if (!pictures) { list.push(entry); continue; }
      try {
        const port = readFileSync(path.join(b.dir, "DevToolsActivePort"), "utf8").split("\n")[0].trim();
        const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(3000) })).json();
        const tab = shownTab(targets);
        entry.tabs = targets.filter(t => t.type === "page").length;
        if (tab) {
          entry.url = tab.url; entry.title = tab.title; shown.add(tab.id);
          const s = socket(tab);
          await s.ready;
          const shot = await s.ask("Page.captureScreenshot", { format: "jpeg", quality: 60, optimizeForSpeed: true });
          if (last.get(b.pid) !== shot.data) { last.set(b.pid, shot.data); say({ type: "frame", pid: b.pid, jpeg: shot.data }); }
        }
      } catch (e) { entry.error = String(e?.message ?? e); }
      list.push(entry);
    }
    for (const pid of [...last.keys()]) if (!seen.has(pid)) { last.delete(pid); terminals.delete(pid); }
    for (const [id, s] of sockets) if (!shown.has(id)) { sockets.delete(id); try { s.ws.close(); } catch {} }
    say({ type: "browsers", list });
    await new Promise(r => setTimeout(r, Math.max(200, (pictures ? 1000 : 2000) - (Date.now() - started))));
  }
}

if (process.argv.includes("--watch")) watch(!process.argv.includes("--count"));
