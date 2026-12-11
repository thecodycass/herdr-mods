// Chat mode: typing to Grok with no call. One message of yours is one turn: Grok may
// use the same tools as on a call (send_to_agent still waits for your Y), then answers.
import { record, addGrokUsage } from "./meeting.js";

// chat: a provider chat (providers/index.js). room: agentRoom or templateRoom (room.js), whose
// tools Grok may use. deps: { hc, confirm, ask, show } as the room's tools need them.
// show: { tool(label), reply(text) } to print as it goes. greeting: true for the opening
// prompt, which isn't yours, so it isn't in the transcript.
// context: what Grok should know first (your reactions), sent along but not part of what you said.
export async function chatTurn({ chat, meeting, text, room, deps, show = {}, greeting = false, context = "" }) {
  if (!greeting) { record(meeting, "you", text); room.youSaid(); }
  const tools = [];
  const r = await chat.send(context ? `${context}\n${text}` : text, {
    runTool: (name, args) => room.runTool(name, args, deps),
    onToolCall: ({ name, args }) => {
      tools.push(name);
      const label = room.label(name, args);
      record(meeting, "grok", `Grok is ${label}`, { kind: "note" });
      show.tool?.(label);
    },
  });
  record(meeting, "grok", r.text);
  show.reply?.(r.text);
  addGrokUsage(meeting, { turns: 1, input: r.usage.input, output: r.usage.output, cached: r.usage.cached });
  room.grokReplied();
  return { ...r, tools };
}

// A one-line editor for a terminal in raw mode. Feed it what stdin gives; it returns the
// line so far and what happened: { buf, events: [{ type: "line", text } | { type: "leave" }] }.
export function feedLine(buf, chunk) {
  const events = [];
  const s = String(chunk).replace(/\x1b\[[0-9;?]*[A-Za-z~]|\x1b[O][A-Za-z]/g, "");   // arrow keys and the like
  for (const ch of s) {
    if (ch === "\x03" || ch === "\x04") { events.push({ type: "leave" }); continue; }   // ctrl-c, ctrl-d
    if (ch === "\r" || ch === "\n") { if (buf.trim()) events.push({ type: "line", text: buf.trim() }); buf = ""; continue; }
    if (ch === "\x7f" || ch === "\b") { buf = [...buf].slice(0, -1).join(""); continue; }
    if (ch === "\x15") { buf = ""; continue; }   // ctrl-u
    if (ch === "\x1b" || ch < " ") continue;
    buf += ch;
  }
  return { buf, events };
}
