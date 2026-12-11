// Reactions you pick in the Call layout (👍, 🤯, …) on their way to the meeting program: the mod
// appends one line per reaction to a file named after the meeting's terminal, and the program
// reads what's new. Mods can't write to a terminal's input without pressing Enter, so a file it is.
import nodeFs from "node:fs";
import os from "node:os";
import path from "node:path";

export const REACTIONS = [
  { emoji: "👍", name: "Like" }, { emoji: "🤯", name: "Mind blown" }, { emoji: "❤️", name: "Love it" }, { emoji: "😂", name: "Funny" },
  { emoji: "👏", name: "Nice work" }, { emoji: "🎉", name: "Yes!" }, { emoji: "🤔", name: "Not sure" }, { emoji: "👎", name: "Disagree" },
];
const KNOWN = new Set(REACTIONS.map((r) => r.emoji));

export const reactionsFile = (terminal, env = process.env) =>
  path.join(env.HERDR_APP_HOME ?? path.join(env.HOME ?? os.homedir(), ".config", "herdr-app"), "data", "call", "reactions", `${String(terminal).replace(/[^\w.-]/g, "_")}.jsonl`);

export function addReaction(terminal, emoji, { env = process.env, fs = nodeFs, at = Date.now() } = {}) {
  if (!KNOWN.has(emoji)) throw new Error(`Not a reaction: ${emoji}`);
  const file = reactionsFile(terminal, env);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, JSON.stringify({ emoji, at }) + "\n");
}

// What's been added since offset: { reactions: [{ emoji, at }], offset }.
export function newReactions(file, offset = 0, { fs = nodeFs } = {}) {
  let text;
  try { text = fs.readFileSync(file, "utf8"); } catch { return { reactions: [], offset }; }
  const bytes = Buffer.byteLength(text);
  if (bytes < offset) offset = 0;   // started over
  const fresh = Buffer.from(text).subarray(offset).toString("utf8");
  const done = fresh.lastIndexOf("\n") + 1;   // a line still being written waits for next time
  const reactions = fresh.slice(0, done).split("\n").filter(Boolean)
    .map((l) => { try { return JSON.parse(l); } catch { return null; } })
    .filter((r) => r && KNOWN.has(r.emoji));
  return { reactions, offset: offset + Buffer.byteLength(fresh.slice(0, done)) };
}

// Who a reaction is for: whoever spoke last, other than you. { who, name, text } or null.
export function reactionTarget(meeting) {
  for (let i = meeting.entries.length - 1; i >= 0; i--) {
    const e = meeting.entries[i];
    if (e.kind !== "say" || e.who === "you") continue;
    return { who: e.who, name: e.who === "grok" ? "Grok" : meeting.participants[e.who]?.name ?? e.who, text: e.text };
  }
  return null;
}
