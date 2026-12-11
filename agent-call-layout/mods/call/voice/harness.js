// The parts of a call that don't depend on which voice provider is talking:
// the briefing, the tools the call agent can use, and their safety checks.
// Everything that touches the machine comes in through `deps`, so tests can fake it.
import path from "node:path";

export const SESSION_CHARS = 24000;   // how much of the agent's screen and history goes in the briefing
export const READ_CHARS = 12000;      // and in a later read_session
export const FILE_LINES = 400;        // read_file gives at most this many lines

export const TOOLS = [
  {
    name: "read_session",
    description: "Read the latest screen and history of the agent you are on a call about, to see what it is doing now.",
    parameters: { type: "object", properties: {}, required: [] },
  },
  {
    name: "read_file",
    description: "Read a text file from the agent's project folder. Paths are relative to that folder. Read-only.",
    parameters: {
      type: "object",
      properties: {
        path: { type: "string", description: "Path inside the agent's project folder, e.g. src/app.ts" },
        offset: { type: "number", description: "First line to read, from 1 (optional)" },
      },
      required: ["path"],
    },
  },
  {
    name: "send_to_agent",
    description: "Propose a short note to type into the working agent. The person must press Y in the call window before it is sent. Use only when the person asks you to pass something on.",
    parameters: {
      type: "object",
      properties: { note: { type: "string", description: "The note, written to the agent, short and specific" } },
      required: ["note"],
    },
  },
];

// mode "voice" for a call, "chat" for typing.
export function instructions(target, session, mode = "voice") {
  const voice = mode === "voice";
  return [
    `You are ${voice ? "on a voice call" : "in a text chat"} with a developer, as a pair-programming partner. You are briefed on one of their coding agents: ${target.program} in ${target.where} (folder ${target.cwd ?? "unknown"}, on ${target.machine ?? "this computer"}).`,
    `That agent keeps working while you ${voice ? "talk" : "chat"}. You don't edit files or run commands. You read, think ${voice ? "out loud " : ""}with the person and help them decide.`,
    voice
      ? "Keep answers short and spoken: one to three sentences unless asked for more. Never read code, paths or long lists aloud; describe them instead."
      : "Keep answers short: a few sentences unless asked for more. Plain text for a terminal: no Markdown tables or headings; short code references are fine.",
    "Use read_session when you need to know what the agent is doing now, and read_file to look at code.",
    `When the person wants something passed to the agent, call send_to_agent with a short, specific note. It is only sent if they press Y in the ${voice ? "call" : "chat"} window, so tell them to press Y. Never claim it was sent unless the tool says so.`,
    "Here is the agent's recent screen and history, oldest first:",
    "<session>",
    session,
    "</session>",
  ].join("\n");
}

export const tail = (text, chars) => (text.length > chars ? "…" + text.slice(-chars) : text);

// The machine and local address of an address like "pc2/t1c".
export function split(address) {
  const i = address.indexOf("/");
  return i < 0 ? { machine: null, local: address } : { machine: address.slice(0, i), local: address.slice(i + 1) };
}

// A path inside the agent's folder, or null when it would leave it.
export function insideFolder(folder, file) {
  if (!folder || typeof file !== "string" || !file.trim()) return null;
  const full = path.posix.resolve(folder, file.trim());
  const root = path.posix.resolve(folder);
  return full === root || full.startsWith(root + "/") ? full : null;
}

// Runs one tool call. deps: { hc(args) -> {code, stdout, stderr}, confirm(note) -> Promise<boolean>, log(text) }
export async function runTool(name, args, target, deps) {
  const { machine } = split(target.address);
  if (name === "read_session") {
    const r = await deps.hc(["read", target.address]);
    return r.code === 0 ? { screen: tail(r.stdout, READ_CHARS) } : { error: r.stderr.trim() || "could not read the session" };
  }
  if (name === "read_file") {
    const file = insideFolder(target.cwd, args?.path);
    if (!file) return { error: "Only files inside the agent's folder can be read." };
    const offset = Math.max(1, Math.floor(Number(args?.offset) || 1));
    const r = await deps.hc(["file", "read", ...(machine ? ["--on", machine] : []), "--offset", String(offset), "--limit", String(FILE_LINES), file]);
    return r.code === 0 ? { path: file, from_line: offset, text: r.stdout } : { error: r.stderr.trim() || "could not read the file" };
  }
  if (name === "send_to_agent") {
    const note = String(args?.note ?? "").trim();
    if (!note) return { error: "The note is empty." };
    const yes = await deps.confirm(note, `${target.program} (${target.where})`);
    if (!yes) return { sent: false, reason: "The person declined, or didn't answer in time. Nothing was sent." };
    const r = await deps.hc(["send", target.address, note]);
    return r.code === 0 ? { sent: true } : { sent: false, error: r.stderr.trim() || "sending failed" };
  }
  return { error: `No tool called ${name}.` };
}

// What the call agent is doing with a tool, in a few words.
export function toolLabel(name, args, target) {
  if (name === "read_file") return `reading ${args?.path ?? "a file"}`;
  if (name === "read_session") return `reading ${target.program}'s session`;
  if (name === "send_to_agent") return "drafting a note";
  return name;
}

// Mic audio that should go to the provider: none while muted, and none while the
// speaker is playing (plus a short tail) unless headphones make full duplex safe.
export function micOpen({ muted, duplex, playingUntil, now, tail: tailMs = 400 }) {
  if (muted) return false;
  if (duplex) return true;
  return now >= playingUntil + tailMs;
}

// How long a chunk of 16-bit mono PCM plays, in ms.
export const pcmMs = (bytes, rate = 24000) => (bytes / 2 / rate) * 1000;

// Live speech-to-text sends what you're saying again and again as it grows ("I want", "I want to
// have", …), sometimes as a new item. Two transcripts are the same utterance when they share the
// item, or one is the start of the other (ignoring case, spaces and punctuation).
const words = (t) => String(t ?? "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
export function sameUtterance(a, b, itemA = null, itemB = null) {
  if (itemA && itemB && itemA === itemB) return true;
  const x = words(a), y = words(b);
  return Boolean(x && y) && (y.startsWith(x) || x.startsWith(y));
}

// Collects what you're saying until it's finished, so each utterance is shown and recorded once.
// done(text): called once per utterance with its final text. Finished: another utterance starts,
// someone else speaks (flush), or nothing new arrives for quietMs.
// A repeat that arrives after it was finished (the same item, or the same words again) never
// makes a new line: a longer one goes to update(result of done, text), a shorter one is dropped.
export function createHearing(done, { quietMs = 2500, update = () => {}, timers = { set: setTimeout, clear: clearTimeout } } = {}) {
  let now = null;    // { text, item, timer }
  let last = null;   // the one finished last: { text, item, kept }
  const flush = () => {
    if (!now) return;
    timers.clear(now.timer);
    const { text, item } = now;
    now = null;
    last = { text, item, kept: done(text) };
  };
  return {
    heard(text, item = null) {
      text = String(text ?? "").trim();
      if (!text) return;
      if (!now && last && sameUtterance(last.text, text, last.item, item)) {
        if (words(text).length > words(last.text).length || (item && item === last.item && text !== last.text)) { last.text = text; update(last.kept, text); }
        return;
      }
      if (now && sameUtterance(now.text, text, now.item, item)) {
        // The longer one is the newer one; a shorter repeat of it changes nothing.
        if (words(text).length >= words(now.text).length || (item && item === now.item)) now.text = text;
        now.item = item ?? now.item;
        timers.clear(now.timer);
      } else {
        flush();
        now = { text, item };
      }
      now.timer = timers.set(flush, quietMs);
    },
    flush,
    get pending() { return now?.text ?? null; },
  };
}
