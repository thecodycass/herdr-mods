// A meeting room: who's in it, what Grok (the host) can do, and the rules that keep it from looping.
// The rules are code, not instructions to the models:
//   1. Only Grok gives turns (give_turn). Participants never trigger each other.
//   2. At most `replies_per_message` participant replies per message of yours, then the room waits for you.
//   3. At most `max_replies` replies in a meeting (everyone but you); then the meeting wraps up.
//   4. A reply that repeats one of the last few is dropped.
// Nobody edits files or runs commands; send_to_agent waits for your Y.
import { TOOLS, instructions as agentInstructions, runTool as agentTool, toolLabel as agentLabel, insideFolder, split, tail, READ_CHARS, FILE_LINES } from "./harness.js";
import { record, addCliUsage, repliesOf } from "./meeting.js";

export const PROMPT_CHARS = 14000;   // how much of the transcript a participant reads each turn
const RECENT = 5;                    // replies a new one is compared with
export const SIMILAR = 0.8;          // and how alike counts as a repeat

// How alike two replies are, 0..1, by their words.
export function similarity(a, b) {
  const words = (s) => new Set(String(s).toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").split(/\s+/).filter((w) => w.length > 2));
  const x = words(a), y = words(b);
  if (!x.size || !y.size) return 0;
  let both = 0;
  for (const w of x) if (y.has(w)) both++;
  return both / Math.min(x.size, y.size) * (Math.min(x.size, y.size) / Math.max(x.size, y.size)) ** 0.25;
}

const ROOM_TOOLS = {
  give_turn: {
    name: "give_turn",
    description: "Give one participant the next turn: they read the meeting so far and answer your question in the chat. Their answer comes back to you. Only you can give turns.",
    parameters: {
      type: "object",
      properties: {
        participant: { type: "string", description: "Who answers: one of the participants' ids" },
        ask: { type: "string", description: "What you want from them, e.g. 'challenge this plan' or 'what would you change?'" },
        repo: { type: "string", description: "Which of the meeting's repos they should read for this turn (optional; default the first)" },
      },
      required: ["participant", "ask"],
    },
  },
  agenda_done: {
    name: "agenda_done",
    description: "Tick an agenda item off when it's covered, then move to the next one.",
    parameters: { type: "object", properties: { item: { type: "string", description: "The agenda item, as written" } }, required: ["item"] },
  },
  read_file: {
    name: "read_file",
    description: "Read a text file from one of the meeting's repos. Read-only.",
    parameters: {
      type: "object",
      properties: {
        repo: { type: "string", description: "The repo's name" },
        path: { type: "string", description: "Path inside the repo, e.g. src/app.ts" },
        offset: { type: "number", description: "First line to read, from 1 (optional)" },
      },
      required: ["repo", "path"],
    },
  },
  read_session: {
    name: "read_session",
    description: "Read the latest screen of a coding agent working in one of the meeting's repos.",
    parameters: { type: "object", properties: { agent: { type: "string", description: "The agent's address, e.g. pc2/t1c" } }, required: ["agent"] },
  },
  send_to_agent: {
    name: "send_to_agent",
    description: "Propose a short note to type into a working agent. The person must press Y in the meeting window before it is sent. Use only when the person asks.",
    parameters: {
      type: "object",
      properties: { agent: { type: "string", description: "The agent's address" }, note: { type: "string", description: "The note, written to the agent, short and specific" } },
      required: ["agent", "note"],
    },
  },
};

// The 1:1 call about one agent (a click on its tile), in the same shape as a template room.
export function agentRoom(target) {
  return {
    kind: "agent", template: "1:1", target, llms: [],
    about: { program: target.program, address: target.address, machine: target.machine, cwd: target.cwd ?? null, where: target.where },
    tools: TOOLS,
    instructions: (mode, session) => agentInstructions(target, session, mode),
    label: (name, args) => agentLabel(name, args, target),
    runTool: (name, args, deps) => agentTool(name, args, target, deps),
    youSaid() {}, grokReplied() {}, capHit: null,
  };
}

// A template meeting. repos: [{ name, github, locations: [{ machine, path }] }] (from repos.json),
// agents: [{ address, program, cwd, where, repo }], llms: [{ id, name, kind, model, effort, ... }],
// limits: { replies_per_message, max_replies }, home: the folder participants run in when no repo is
// on this Mac (or its folder is gone). exists(path): whether a folder is there on this Mac.
// Participants run where a repo is: its copy on this Mac if there is one, else on its machine
// (pc2), so they can read the code there.
export function placeFor(repo, exists = () => true) {
  const mac = repo?.locations.find((l) => !l.machine && exists(l.path));
  if (mac) return { machine: null, path: mac.path, repo: repo.name };
  const far = repo?.locations.find((l) => l.machine);
  return far ? { machine: far.machine, path: far.path, repo: repo.name } : null;
}

export function templateRoom({ template, repos = [], agents = [], llms = [], limits = {}, meeting, home, exists = () => true }) {
  const place = repos.map((r) => placeFor(r, exists)).find(Boolean) ?? { machine: null, path: home, repo: null };
  const room = {
    kind: "template", template: template.name, templateInfo: template, repos, agents, llms, meeting,
    place, exists,
    get cwd() { return room.place.path; },
    limits: { replies_per_message: limits.replies_per_message ?? 4, max_replies: limits.max_replies ?? 60 },
    sinceYou: 0, capHit: null,
    about: { topic: template.name, repos: repos.map((r) => r.name), participants: llms.map((l) => l.name) },
    tools: [...(llms.length ? [ROOM_TOOLS.give_turn] : []), ROOM_TOOLS.agenda_done, ...(repos.length ? [ROOM_TOOLS.read_file] : []), ...(agents.length ? [ROOM_TOOLS.read_session, ROOM_TOOLS.send_to_agent] : [])],
    youSaid() { room.sinceYou = 0; },
    grokReplied() { room.checkReplies(); },
    checkReplies() {
      if (!room.capHit && repliesOf(meeting) >= room.limits.max_replies) room.capHit = `${room.limits.max_replies}-reply cap`;
    },
    instructions: (mode) => roomInstructions(room, mode),
    label: (name, args) => roomLabel(room, name, args),
    runTool: (name, args, deps) => roomTool(room, name, args, deps),
  };
  return room;
}

const findLlm = (room, who) => room.llms.find((l) => [l.id, l.name].some((x) => String(x).toLowerCase() === String(who ?? "").trim().toLowerCase()));

export function roomLabel(room, name, args) {
  if (name === "give_turn") return `giving ${findLlm(room, args?.participant)?.name ?? args?.participant ?? "someone"} a turn`;
  if (name === "agenda_done") return `ticking off "${args?.item ?? ""}"`;
  if (name === "read_file") return `reading ${args?.repo ?? ""}/${args?.path ?? "a file"}`;
  if (name === "read_session") return `reading ${args?.agent ?? "an agent"}'s session`;
  if (name === "send_to_agent") return `drafting a note to ${args?.agent ?? "an agent"}`;
  return name;
}

export function roomInstructions(room, mode) {
  const voice = mode === "voice", t = room.templateInfo;
  const where = (r) => r.locations.map((l) => `${l.machine ?? "this Mac"}:${l.path}`).join(", ");
  return [
    `You are Grok, hosting a "${t.name}" meeting with a developer${voice ? " on a voice call" : " in a text chat"}. ${t.about ?? ""}`,
    voice ? `Keep what you say short and spoken: one to three sentences. Never read code, paths or long lists aloud. What the developer says reaches you through speech-to-text, so names can come out wrong (a repo called tide-tables might arrive as "tight tables"): read them as the closest repo, agent, participant or term in this meeting${room.repos.length ? ` (${room.repos.map((r) => r.name).join(", ")})` : ""}, and use the right spelling yourself.` : "Keep messages short: a few sentences. Plain text for a terminal: no Markdown tables or headings.",
    `Agenda: ${t.agenda.map((a, i) => `${i + 1}. ${a}`).join("  ")}. Keep to it: when an item is covered, call agenda_done and move on, so the meeting doesn't wander.`,
    `The meeting has at most ${room.meeting.caps.max_minutes} minutes; you'll be told when two are left.`,
    room.llms.length
      ? `Participants who type in the chat: ${room.llms.map((l) => `${l.name} (id "${l.id}")`).join(", ")}. They can't hear you: the only way to get an answer from one is to call give_turn for it, one at a time, in the same reply where you ask. Saying "Claude, what do you think?" without calling give_turn gets no answer, so never ask a participant anything without calling give_turn. They can read the code of the repo you name in give_turn, on whichever machine it's on. After their answer, sum it up in one sentence and move on; mention their posts when it matters ("Codex posted a concern"). At most ${room.limits.replies_per_message} participant replies per message from the developer; then wait for the developer.`
      : "It's just you and the developer.",
    room.repos.length ? `Repos in this meeting: ${room.repos.map((r) => `${r.name}${r.github ? ` (github ${r.github})` : ""} at ${where(r)}`).join("; ")}. Use read_file to look at code.` : "No repos were picked for this meeting.",
    room.agents.length ? `Coding agents working in these repos: ${room.agents.map((a) => `${a.address} (${a.program}, ${a.where}, in ${a.repo})`).join("; ")}. Use read_session to see what one is doing.` : "",
    "Nobody edits files or runs commands. When the developer wants a note passed to an agent, call send_to_agent; it is only sent if they press Y in the meeting window, so tell them to press Y. Never claim it was sent unless the tool says so.",
  ].filter(Boolean).join("\n");
}

// What a participant gets for its turn: the room, the transcript so far, and Grok's question.
export function participantPrompt(room, llm, ask, place = null) {
  const m = room.meeting, t = room.templateInfo;
  const lines = m.entries.filter((e) => e.kind === "say").map((e) => `${e.who === "you" ? "Developer" : e.who === "grok" ? "Grok" : m.participants[e.who]?.name ?? e.who}: ${e.text}`);
  return [
    `You are ${llm.name}, a participant in a "${t.name}" meeting with a developer, hosted by Grok. Others in the chat: Grok${room.llms.filter((l) => l !== llm).map((l) => `, ${l.name}`).join("")}.`,
    `Agenda: ${t.agenda.join(" · ")}.`,
    room.repos.length ? `Repos: ${room.repos.map((r) => `${r.name} (${r.locations.map((l) => `${l.machine ?? "this Mac"}:${l.path}`).join(", ")})`).join("; ")}.` : "",
    `You're started in ${place?.path ?? room.place.path}${(place ?? room.place).machine ? ` on ${(place ?? room.place).machine}` : ""}${(place ?? room.place).repo ? `, the ${(place ?? room.place).repo} repo` : ""}. Read files there as you need; never change anything.`,
    "Rules: you only read. Don't edit files or run commands. Answer only what Grok asks you. Add something new: don't repeat what's been said. Don't ask the others to reply.",
    "Be quick: this is a live meeting and everyone is waiting. Read only the few files you need (at most three), or none if you can answer without them.",
    "Keep it short and easy to read: at most about 80 words, no preamble. For anything with several parts or steps, use short bullet points (\"- \"), one idea each. Plain text otherwise: no headings or tables.",
    "The meeting so far, oldest first:",
    "<transcript>",
    tail(lines.join("\n"), PROMPT_CHARS),
    "</transcript>",
    `Grok asks you: ${ask}`,
  ].filter(Boolean).join("\n");
}

// deps: { hc, confirm(note, who), ask(llm, prompt, cwd) -> { text, usage, api_cost, error }, show: { reply(name, text), note(text) } }
export async function roomTool(room, name, args, deps) {
  const m = room.meeting;
  if (name === "give_turn") {
    const llm = findLlm(room, args?.participant);
    if (!llm) return { error: `No participant called ${args?.participant}. Participants: ${room.llms.map((l) => l.id).join(", ") || "none"}.` };
    if (room.capHit) return { error: `The meeting hit its ${room.capHit}. Wrap up.` };
    if (room.sinceYou >= room.limits.replies_per_message) return { error: `${room.limits.replies_per_message} participant replies since the developer's last message. Wait for the developer before giving another turn.` };
    const ask = String(args?.ask ?? "").trim() || "What do you think?";
    const repo = args?.repo ? room.repos.find((r) => r.name.toLowerCase() === String(args.repo).trim().toLowerCase()) : null;
    if (args?.repo && !repo) return { error: `No repo called ${args.repo} in this meeting. Repos: ${room.repos.map((r) => r.name).join(", ") || "none"}.` };
    const place = (repo && placeFor(repo, room.exists)) || room.place;
    const res = await deps.ask(llm, participantPrompt(room, llm, ask, place), place.path, place.machine);
    addCliUsage(m, llm.id, llm.name, res.usage, res.api_cost, res.text ? 1 : 0);
    if (res.error || !res.text) {
      record(m, llm.id, `${llm.name} couldn't answer: ${res.error ?? "no answer"}`, { kind: "note" });
      deps.show?.note?.(`${llm.name} couldn't answer: ${res.error ?? "no answer"}`);
      return { error: `${llm.name} couldn't answer: ${res.error ?? "no answer"}` };
    }
    const recent = m.entries.filter((e) => e.kind === "say" && e.who !== "you").slice(-RECENT);
    const same = recent.find((e) => similarity(e.text, res.text) >= SIMILAR);
    if (same) {
      record(m, llm.id, `${llm.name}'s reply was dropped: it repeated what was already said`, { kind: "note" });
      deps.show?.note?.(`${llm.name}'s reply was dropped: it repeated what was already said`);
      return { dropped: true, reason: `${llm.name} only repeated what was already said. Move on.` };
    }
    room.sinceYou++;
    record(m, llm.id, res.text);
    deps.show?.reply?.(llm.name, res.text);
    room.checkReplies();
    return { participant: llm.name, reply: res.text };
  }
  if (name === "agenda_done") {
    const item = m.agenda.find((a) => a.toLowerCase() === String(args?.item ?? "").trim().toLowerCase());
    if (!item) return { error: `No agenda item "${args?.item}". Items: ${m.agenda.join(", ")}.` };
    if (!m.agendaDone.includes(item)) m.agendaDone.push(item);
    return { done: m.agendaDone, next: m.agenda.find((a) => !m.agendaDone.includes(a)) ?? null };
  }
  if (name === "read_file") {
    const repo = room.repos.find((r) => r.name.toLowerCase() === String(args?.repo ?? "").toLowerCase());
    if (!repo) return { error: `No repo called ${args?.repo} in this meeting.` };
    const loc = repo.locations.find((l) => !l.machine) ?? repo.locations[0];
    const file = insideFolder(loc?.path, args?.path);
    if (!file) return { error: "Only files inside the repo can be read." };
    const offset = Math.max(1, Math.floor(Number(args?.offset) || 1));
    const r = await deps.hc(["file", "read", ...(loc.machine ? ["--on", loc.machine] : []), "--offset", String(offset), "--limit", String(FILE_LINES), file]);
    return r.code === 0 ? { path: file, from_line: offset, text: r.stdout } : { error: r.stderr.trim() || "could not read the file" };
  }
  const agent = room.agents.find((a) => a.address === String(args?.agent ?? "").trim());
  if (name === "read_session") {
    if (!agent) return { error: `No agent ${args?.agent} in this meeting's repos.` };
    const r = await deps.hc(["read", agent.address]);
    return r.code === 0 ? { screen: tail(r.stdout, READ_CHARS) } : { error: r.stderr.trim() || "could not read the session" };
  }
  if (name === "send_to_agent") {
    if (!agent) return { error: `No agent ${args?.agent} in this meeting's repos.` };
    const note = String(args?.note ?? "").trim();
    if (!note) return { error: "The note is empty." };
    const yes = await deps.confirm(note, `${agent.program} (${agent.where})`);
    if (!yes) return { sent: false, reason: "The person declined, or didn't answer in time. Nothing was sent." };
    const r = await deps.hc(["send", agent.address, note]);
    return r.code === 0 ? { sent: true } : { sent: false, error: r.stderr.trim() || "sending failed" };
  }
  return { error: `No tool called ${name}.` };
}

// The agents working in the picked repos: hc ls terminals with a status whose folder is inside a repo location.
export function agentsIn(repos, terminals) {
  const out = [];
  for (const t of terminals ?? []) {
    if (!t.status || !t.cwd) continue;
    const machine = split(t.address).machine;
    const repo = repos.find((r) => r.locations.some((l) => (l.machine ?? null) === machine && insideFolder(l.path, t.cwd) !== null));
    if (repo) out.push({ address: t.address, cwd: t.cwd, repo: repo.name, program: t.agent === "claude-code" ? "Claude Code" : t.agent === "codex" ? "Codex" : (t.agent ?? "agent"), where: t.where ?? t.address });
  }
  return out;
}

// Grok sometimes asks a participant out loud ("Claude, what would you add?") without calling
// give_turn, and then nobody answers. The participant a reply ends by asking, if any: its last
// sentence is a question that names exactly one participant.
export function addressedTo(room, text) {
  const t = String(text ?? "").trim();
  if (!room.llms?.length || !t.endsWith("?")) return null;
  const last = t.split(/(?<=[.!?])\s+/).filter(Boolean).pop() ?? "";
  const named = room.llms.filter((l) => new RegExp(`\\b${l.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(last));
  return named.length === 1 ? named[0].id : null;
}
