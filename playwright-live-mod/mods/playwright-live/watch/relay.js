// Runs on this computer while the Playwright Live panel is open: starts the watcher on each machine
// (over ssh, or here) and keeps what it reports in <home>/data/playwright-live/, where the panel reads it:
//   state.json      { at, machines: { <machine>: { ok, error, browsers: [{ pid, terminal, url, title, tabs, frame, error }] } } }
//   frames/*.jpg    the latest picture of each browser (a new name each time, so the panel redraws it)
// frameAt is when the browser's picture was last taken (unchanged pictures aren't sent again).
// The button writes wanted.json ({ at, machines, pictures }) every few seconds; when it stops, the relay ends.
// pictures is false while the panel is closed: the watchers then only count browsers, for the button.
//   node relay.js <herdr home>
import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const LOCAL = "local";
const WATCHER = fs.readFileSync(path.join(path.dirname(fileURLToPath(import.meta.url)), "watcher.js"), "utf8");

// The command that runs the watcher on a machine; its source goes in on stdin.
export function watcherCommand(machine, pictures = true) {
  const node = ["node", "--input-type=module", "-", "--watch", ...(pictures ? [] : ["--count"])];
  if (machine === LOCAL) return [process.execPath, node.slice(1)];
  // A login shell, so node is on the PATH the way it is when you ssh in.
  return ["ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=10", "-o", "ServerAliveInterval=15", machine, `bash -lc 'exec ${node.join(" ")}'`]];
}

// A JPEG's size, from its start-of-frame marker: { width, height }, or null.
export function jpegSize(buf) {
  for (let i = 2; i + 9 < buf.length;) {
    if (buf[i] !== 0xff) return null;
    const marker = buf[i + 1], length = buf.readUInt16BE(i + 2);
    if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return { height: buf.readUInt16BE(i + 5), width: buf.readUInt16BE(i + 7) };
    i += 2 + length;
  }
  return null;
}

export const safe = name => String(name).replace(/[^\w.-]/g, "_");

// Keeps one machine's watcher running and its reports in state.
export class Machine {
  constructor(name, dir, changed, { start = spawn, now = Date.now, pictures = true } = {}) {
    Object.assign(this, { name, dir, changed, start, now, pictures });
    this.state = { ok: false, error: null, browsers: [] };
    this.frames = new Map(); this.seq = 0; this.stopped = false;
    this.run();
  }

  run() {
    if (this.stopped) return;
    const [cmd, args] = watcherCommand(this.name, this.pictures);
    const child = this.child = this.start(cmd, args, { stdio: ["pipe", "pipe", "pipe"] });
    let buffer = "", stderr = "";
    child.stdin.on("error", () => {});
    child.stdin.end(WATCHER);
    child.stdout.on("data", d => {
      if (child !== this.child) return;   // replaced by setPictures
      buffer += d;
      let i;
      while ((i = buffer.indexOf("\n")) >= 0) { const line = buffer.slice(0, i); buffer = buffer.slice(i + 1); this.line(line); }
    });
    child.stderr.on("data", d => { stderr = (stderr + d).slice(-2000); });
    child.on("error", e => { stderr = String(e.message); });
    child.on("close", code => {
      if (this.stopped || child !== this.child) return;
      const why = stderr.trim().split("\n").pop() || `stopped (${code})`;
      this.state = { ok: false, error: why, browsers: [] };
      this.changed();
      setTimeout(() => this.run(), 5000);
    });
  }

  line(text) {
    let m;
    try { m = JSON.parse(text); } catch { return; }
    if (m.type === "frame") {
      const file = path.join(this.dir, `${safe(this.name)}-${m.pid}-${++this.seq}.jpg`);
      const bytes = Buffer.from(m.jpeg, "base64");
      fs.writeFileSync(file, bytes);
      const old = this.frames.get(m.pid);
      this.frames.set(m.pid, { file: path.basename(file), at: this.now(), size: jpegSize(bytes) });
      if (old) setTimeout(() => fs.rm(path.join(this.dir, old.file), { force: true }, () => {}), 3000);   // the panel may still be drawing it
    }
    if (m.type === "browsers") {
      // A browser whose picture was taken this round is live, even if the picture didn't change.
      const live = new Set(m.list.map(b => b.pid)), now = this.now();
      for (const b of m.list) if (!b.error && this.frames.has(b.pid)) this.frames.get(b.pid).seen = now;
      for (const [pid, f] of this.frames) if (!live.has(pid)) { this.frames.delete(pid); fs.rm(path.join(this.dir, f.file), { force: true }, () => {}); }
      this.state = { ok: true, error: null, browsers: m.list.map(b => ({ ...b, frame: this.frames.get(b.pid)?.file ?? null, frameAt: this.frames.get(b.pid)?.seen ?? this.frames.get(b.pid)?.at ?? null, size: this.frames.get(b.pid)?.size ?? null })) };
    }
    this.changed();
  }

  // The panel opened or closed: start the watcher again with or without pictures.
  setPictures(pictures) {
    if (pictures === this.pictures || this.stopped) return;
    this.pictures = pictures;
    if (!pictures) { for (const f of this.frames.values()) fs.rm(path.join(this.dir, f.file), { force: true }, () => {}); this.frames.clear(); }
    const old = this.child;
    this.run();
    try { old?.kill(); } catch {}
  }

  stop() { this.stopped = true; try { this.child?.kill(); } catch {} }
}

function main(home) {
  const root = path.join(home, "data", "playwright-live"), frames = path.join(root, "frames");
  fs.rmSync(frames, { recursive: true, force: true });
  fs.mkdirSync(frames, { recursive: true });
  const machines = new Map();
  let dirty = true;
  const write = () => {
    if (!dirty) return;
    dirty = false;
    const state = { at: Date.now(), machines: Object.fromEntries([...machines].map(([n, m]) => [n, m.state])) };
    fs.writeFileSync(path.join(root, "state.tmp"), JSON.stringify(state));
    fs.renameSync(path.join(root, "state.tmp"), path.join(root, "state.json"));
  };
  const check = () => {
    let wanted = null;
    try { wanted = JSON.parse(fs.readFileSync(path.join(root, "wanted.json"), "utf8")); } catch {}
    if (!wanted || Date.now() - wanted.at > 20000) {
      for (const m of machines.values()) m.stop();
      fs.rmSync(frames, { recursive: true, force: true });
      fs.rmSync(path.join(root, "state.json"), { force: true });
      process.exit(0);
    }
    const pictures = wanted.pictures !== false;
    for (const name of wanted.machines) if (!machines.has(name)) machines.set(name, new Machine(name, frames, () => { dirty = true; }, { pictures }));
    for (const m of machines.values()) m.setPictures(pictures);
    for (const [name, m] of machines) if (!wanted.machines.includes(name)) { m.stop(); machines.delete(name); dirty = true; }
  };
  check();
  setInterval(check, 2000);
  setInterval(write, 250);
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(sig, () => { for (const m of machines.values()) m.stop(); process.exit(0); });
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) main(process.argv[2]);
