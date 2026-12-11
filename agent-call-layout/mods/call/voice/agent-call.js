#!/usr/bin/env node
// A meeting with Grok, by voice or typed. Two ways in:
//   node agent-call.js <agent terminal> [--chat]                     a 1:1 call about one agent (a click on its tile)
//   node agent-call.js --template <folder> [--repo <name>]... [--llm <id>]... [--voice|--chat]
//                                                                    a meeting from a template (the Meetings menu)
// Runs in a Herdr terminal on this Mac (the mic and speaker are here); agents and repos can be anywhere.
// Call keys: m mute/unmute · space stop the reply · y/n answer a hand-off · q leave.
// Chat keys: type and Enter to send · y/n answer a hand-off · ctrl-c leave.
// It's saved to ~/Documents/Meetings when it ends: at your Leave, or at the time, reply or cost cap.
import { spawn, execFile } from "node:child_process";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";
import { micOpen, pcmMs, split, tail, SESSION_CHARS, createHearing } from "./harness.js";
import { load, loadChat } from "./providers/index.js";
import { createMeeting, record, addGrokUsage, capCheck, end, writeMeeting, writeWriteUp, expandHome, totals, dollars, mmss } from "./meeting.js";
import { chatTurn, feedLine } from "./chat.js";
import { agentRoom, templateRoom, agentsIn, addressedTo } from "./room.js";
import { reactionsFile, newReactions, reactionTarget, REACTIONS } from "./reactions.js";
import { loadSettings } from "./settings.js";
import { seedTemplates, loadTemplate, formats as templateFormats } from "./templates.js";
import { askLlm, whichCommand } from "./llm.js";
import { writeUp } from "./writeup.js";
import { readRepos } from "./setup.js";

const C = { dim: "\x1b[2m", bold: "\x1b[1m", cyan: "\x1b[36m", green: "\x1b[32m", yellow: "\x1b[33m", red: "\x1b[31m", magenta: "\x1b[35m", blue: "\x1b[34m", inv: "\x1b[7m", off: "\x1b[0m" };
const run = (cmd, args) => new Promise((resolve) => execFile(cmd, args, { maxBuffer: 32 << 20 }, (err, stdout, stderr) =>
  resolve({ code: err ? (typeof err.code === "number" ? err.code : 1) : 0, stdout: String(stdout ?? ""), stderr: String(stderr ?? err?.message ?? "") })));
const hc = (args) => run("hc", args);

const argv = process.argv.slice(2);
const flag = (name) => { const i = argv.indexOf(`--${name}`); return i >= 0 ? argv[i + 1] : undefined; };
const flags = (name) => argv.flatMap((a, i) => (a === `--${name}` && argv[i + 1] ? [argv[i + 1]] : []));
const WITH_VALUE = new Set(["--provider", "--template", "--repo", "--llm", "--note"]);
const address = argv.find((a, i) => !a.startsWith("--") && !WITH_VALUE.has(argv[i - 1]));
const templateName = flag("template");

const { settings, error: settingsError } = loadSettings();
const providerName = flag("provider") ?? settings.provider ?? "grok";
const grok = settings[providerName] ?? {};
const mset = settings.meetings ?? {};
const self = process.env.HC_TERMINAL_ID;   // this meeting's own terminal, for its labels
const label = (...kv) => { if (self) hc(["label", self, ...kv]); };

// Who has the floor, for the participant tiles: "grok", an LLM's id, or "" (listening to you).
let speaking = null;
const setSpeaking = (who) => { if (who !== speaking) { speaking = who; label(`call.speaking=${who}`); } };

// The meeting's Scratch Pad note: made when it starts, for your notes; the action items and a
// link to the meeting's folder are added when it ends. Never overwrites a note that's there.
const noteName = flag("note");
const notePath = noteName ? path.join(process.env.SCRATCHPAD_DIR ?? path.join(os.homedir(), "Documents", "Scratchpad"), `${noteName.replace(/[/\\:]/g, "-")}.md`) : null;
function startNote(title, agenda) {
  if (!notePath || fs.existsSync(notePath)) return;
  try {
    fs.mkdirSync(path.dirname(notePath), { recursive: true });
    fs.writeFileSync(notePath, `# ${title}\n\n${agenda.length ? `Agenda: ${agenda.join(" · ")}\n\n` : ""}## Notes\n\n`);
  } catch {}
}
function finishNote(folder, actions) {
  if (!notePath || !fs.existsSync(notePath)) return;
  try {
    // The file's own title ("# Action items · …") would repeat the heading above it.
    const body = actions.trim().replace(/^# .*\n+/, "").trim();
    const items = body ? `\n## Action items\n\n${body}\n` : "";
    fs.appendFileSync(notePath, `${items}\nMeeting folder: ${folder}\n`);
  } catch {}
}

// Output. In chat mode the line you're typing stays at the bottom, below everything printed.
let typing = null;
const promptLine = () => `${C.cyan}›${C.off} ${typing}`;
const say = (s = "") => {
  if (typing === null) return process.stdout.write(s + "\n");
  process.stdout.write(`\r\x1b[2K${s}\n${promptLine()}`);
};

function fail(message) {
  typing = null;
  say(`\n${C.red}${message}${C.off}`);
  say(`${C.dim}Press any key to close.${C.off}`);
  process.stdin.setRawMode?.(true);
  process.stdin.resume();
  process.stdin.once("data", () => process.exit(1));
}

// Caps: the settings, with the template's own where it sets them. The warning stays the same
// time before the end (2 minutes by default).
function capsFor(template) {
  const max = template?.max_minutes ?? mset.max_minutes ?? 20;
  const lead = Math.max(0, (mset.max_minutes ?? 20) - (mset.warn_minutes ?? 18));
  return {
    max_minutes: max, warn_minutes: Math.max(0, max - lead),
    cost_cap: template?.cost_cap ?? mset.cost_cap ?? 2,
    max_replies: template?.max_replies ?? mset.max_replies ?? 60,
    replies_per_message: template?.replies_per_message ?? mset.replies_per_message ?? 4,
  };
}

// The room for this meeting, from the arguments.
async function setUp() {
  try { seedTemplates(); } catch {}
  if (templateName) {
    const template = loadTemplate(templateName);
    const mode = argv.includes("--chat") ? "chat" : argv.includes("--voice") ? "voice" : template.voice ? "voice" : "chat";
    const known = readRepos().repos;
    const repos = flags("repo").map((n) => known.find((r) => r.name === n)).filter(Boolean);
    const missingRepos = flags("repo").filter((n) => !known.some((r) => r.name === n));
    const llms = [], skipped = [];
    for (const id of flags("llm")) {
      const l = settings.llms?.[id];
      if (!l) { skipped.push(`${id} (not in settings)`); continue; }
      if (!(await whichCommand(l.command))) { skipped.push(`${l.name ?? id} (not installed)`); continue; }
      llms.push({ id, ...l, name: l.name ?? id });
    }
    let terminals = [];
    try { terminals = JSON.parse((await hc(["ls", "--json"])).stdout).terminals ?? []; } catch {}
    const agents = agentsIn(repos, terminals);
    const caps = capsFor(template);
    const meeting = createMeeting({
      template: template.name, mode, caps, prices: grok.prices ?? {},
      model: mode === "voice" ? grok.model ?? "grok-voice-latest" : grok.chat_model ?? "grok-4.3",
      agenda: template.agenda, repos: repos.map((r) => r.name),
      about: { topic: template.name, repos: repos.map((r) => r.name) },
      people: [{ name: "You", role: "you" }, { name: "Grok", role: "host", provider: providerName, model: mode === "voice" ? grok.model : grok.chat_model, mode },
        ...llms.map((l) => ({ name: l.name, role: "participant", id: l.id, model: l.model, effort: l.effort, via: `${l.command} (CLI)` }))],
    });
    const room = templateRoom({ template, repos, agents, llms, limits: caps, meeting, home: os.homedir(), exists: (p) => fs.existsSync(p) });
    const notes = [
      missingRepos.length && `Not in repos.json, so left out: ${missingRepos.join(", ")}`,
      skipped.length && `Left out: ${skipped.join(", ")}`,
    ].filter(Boolean);
    return { room, meeting, mode, template, notes, session: "" };
  }

  if (!address) throw new Error("Usage: agent-call.js <agent terminal> [--chat] | --template <name> [--repo <name>]... [--llm <id>]...");
  const info = await hc(["get", address, "--json"]);
  if (info.code !== 0) throw new Error(`Can't find ${address}: ${info.stderr.trim()}`);
  const t = JSON.parse(info.stdout);
  const target = {
    address, machine: split(address).machine, cwd: t.foreground?.cwd ?? t.cwd,
    program: t.status?.app === "claude-code" ? "Claude Code" : t.status?.app === "codex" ? "Codex" : (t.foreground?.name ?? "agent"),
    where: t.labels?.where ?? address,
  };
  const mode = argv.includes("--chat") ? "chat" : "voice";
  let template = null;
  try { template = loadTemplate("1-1"); } catch {}   // for its write-up formats
  const room = agentRoom(target);
  const meeting = createMeeting({
    template: "1:1", mode, about: room.about, caps: capsFor(null), prices: grok.prices ?? {},
    model: mode === "voice" ? grok.model ?? "grok-voice-latest" : grok.chat_model ?? "grok-4.3",
  });
  const session = await hc(["read", address]);
  return { room, meeting, mode, template, notes: [], session: tail(session.stdout, SESSION_CHARS) };
}

async function main() {
  let setup;
  try { setup = await setUp(); } catch (e) { return fail(e.message); }
  const { room, meeting, mode, template, notes, session } = setup;
  const title = room.kind === "agent" ? `${room.target.program} · ${room.target.where}` : `${template.name}${room.repos.length ? ` · ${room.repos.map((r) => r.name).join(", ")}` : ""}`;

  const key = await run("security", ["find-generic-password", "-s", `${providerName}-api-key`, "-w"]);
  if (key.code !== 0 || !key.stdout.trim()) return fail(`No API key for ${providerName}. Add it with: security add-generic-password -s ${providerName}-api-key -a "$USER" -w`);
  if (mode === "voice") for (const program of ["rec", "play"]) if ((await run("which", [program])).code !== 0) return fail(`${program} is missing. Install it with: brew install sox`);
  const apiKey = key.stdout.trim();
  const root = process.env.MEETINGS_HOME ?? expandHome(mset.folder ?? "~/Documents/Meetings");
  const keep = mset.record !== false;

  // A hand-off waits for a Y or N keypress from the person, never from the model.
  let pending = null, leaving = false;
  const confirm = (note, who) => new Promise((resolve) => {
    say("");
    say(`${C.yellow}${C.bold}Send this to ${who}?${C.off}`);
    for (const line of note.split("\n")) say(`${C.yellow}│${C.off} ${line}`);
    say(`${C.inv} Y ${C.off} send   ${C.inv} N ${C.off} don't send   ${C.dim}(2 minutes)${C.off}`);
    const timer = setTimeout(() => { pending = null; say(`${C.dim}Not sent: no answer.${C.off}`); resolve(false); }, 120000);
    pending = (yes) => {
      clearTimeout(timer); pending = null;
      say(yes ? `${C.green}Sending to ${who}.${C.off}` : `${C.dim}Not sent.${C.off}`);
      record(meeting, "you", yes ? `Y: send the note to ${who}` : `N: don't send the note to ${who}`, { kind: "note" });
      resolve(yes);
    };
  });
  const colors = [C.magenta, C.blue, C.green, C.yellow];
  const deps = {
    hc, confirm,
    ask: async (llm, prompt, cwd, machine) => {
      say(`${C.dim}  … ${llm.name} is thinking${machine ? ` on ${machine}` : ""}${C.off}`);
      setSpeaking(llm.id);
      try { return await askLlm(llm, prompt, { cwd, machine }); } finally { setSpeaking(mode === "chat" ? "grok" : ""); }
    },
    show: {
      reply: (name, text) => say(`${colors[room.llms.findIndex((l) => l.name === name) % colors.length] ?? ""}${C.bold}${name}${C.off} ${text}`),
      note: (text) => say(`${C.dim}  ${text}${C.off}`),
    },
  };

  // Grok asked a participant out loud without handing over (give_turn): it gets the turn anyway,
  // so nobody waits on an answer that would never come. Returns what to tell Grok, or null.
  const autoTurn = async (grokText) => {
    const id = addressedTo(room, grokText);
    if (!id || leaving) return null;
    const llm = room.llms.find((l) => l.id === id);
    record(meeting, "grok", `Grok asked ${llm.name} without handing over, so ${llm.name} gets the turn`, { kind: "note" });
    const out = await room.runTool("give_turn", { participant: id, ask: grokText }, deps).catch((e) => ({ error: String(e?.message ?? e) }));
    return out?.reply ? `(${llm.name} answered in the chat: ${out.reply})\nSum it up in one sentence and go on with the agenda.` : null;
  };

  // Reactions from the Call layout: recorded against whoever spoke last, shown on their tile, and
  // passed to Grok quietly (in a voice call now; in a chat with your next message).
  const reactionPath = self ? reactionsFile(self) : null;
  let reactionOffset = 0, tellGrok = () => {};
  const toldLater = [];
  try { if (reactionPath) reactionOffset = fs.statSync(reactionPath).size; } catch {}
  const reactionTimer = reactionPath && setInterval(() => {
    if (leaving) return;
    const r = newReactions(reactionPath, reactionOffset);
    reactionOffset = r.offset;
    for (const { emoji } of r.reactions) {
      const to = reactionTarget(meeting), name = REACTIONS.find((x) => x.emoji === emoji)?.name ?? "";
      const about = to ? ` to ${to.name}: "${to.text.length > 80 ? to.text.slice(0, 77) + "…" : to.text}"` : "";
      record(meeting, "you", `You reacted ${emoji}${about}`, { kind: "note" });
      say(`${C.dim}  You reacted ${emoji}${to ? ` to ${to.name}` : ""}${C.off}`);
      label(`call.reaction=${emoji}|${to?.who ?? ""}|${Date.now()}`);
      tellGrok(`(The developer reacted ${emoji}${name ? ` (${name})` : ""}${about}. Take it into account; don't answer it on its own.)`);
    }
  }, 500);

  // Ending: the files are written before anything else, whoever ends it; then the write-up.
  let stop = () => {}, clockTimer = null;
  const leave = async (code = 0, endedBy = "you") => {
    if (leaving) return;
    leaving = true;
    clearInterval(clockTimer);
    if (reactionTimer) clearInterval(reactionTimer);
    try { if (reactionPath) fs.rmSync(reactionPath, { force: true }); } catch {}
    stop();
    end(meeting, endedBy);
    typing = null;
    say("");
    if (meeting.entries.some((e) => e.kind === "say")) {
      try {
        let actionsText = "";
        const folder = writeMeeting(meeting, { root, record: keep });
        say(`${C.dim}Saved to ${folder}${keep ? "" : " (recording is off: cost only)"}${C.off}`);
        const forms = template && keep && mset.write_up !== false ? templateFormats(template) : {};
        if (Object.keys(forms).length) {
          label("call.state=saving");
          say(`${C.dim}Grok is writing ${Object.keys(forms).join(" and ")}…${C.off}`);
          try {
            const files = await writeUp({ chat: loadChat(providerName)({ apiKey, config: grok }), meeting, formats: forms });
            writeWriteUp(meeting, folder, files, { root });
            say(`${C.dim}Wrote ${Object.keys(files).join(" and ")}.${C.off}`);
            actionsText = files["action-items.md"] ?? "";
          } catch (e) { say(`${C.yellow}No write-up: ${e.message}${C.off}`); }
        }
        finishNote(folder, actionsText);
        const tot = totals(meeting);
        say(`${C.dim}${mmss(meeting.endedAt - meeting.startedAt)} · ${tot.turns} replies · ${dollars(tot.billed)} billed${tot.api > tot.billed ? ` · ${dollars(tot.api)} at API rates` : ""}${C.off}`);
      } catch (e) { say(`${C.red}Couldn't save the meeting: ${e.message}${C.off}`); }
    }
    label("call.muted=", "call.state=", "call.speaking=", "call.reaction=");
    // The window closes with this program, so what was saved stays readable for a moment.
    const linger = Number(process.env.AGENT_CALL_CLOSE_MS ?? 5000);
    say(`${C.dim}${mode === "voice" ? "Call" : "Chat"} ended${endedBy === "you" ? "" : `: ${endedBy}`}.${linger > 500 ? ` Closing in ${Math.round(linger / 1000)}s; any key closes now.` : ""}${C.off}`);
    process.stdin.removeAllListeners("data");
    process.stdin.once("data", () => process.exit(code));
    setTimeout(() => process.exit(code), linger);
  };
  process.on("SIGTERM", () => leave());
  process.on("SIGHUP", () => leave());

  // Caps: the time (a warning first), the replies, and the spend.
  let warned = false, onWarn = () => {};
  clockTimer = setInterval(() => {
    if (leaving) return;
    const c = capCheck(meeting);
    if (c === "warn" && !warned) {
      warned = true;
      const left = Math.round((meeting.caps.max_minutes - meeting.caps.warn_minutes) * 10) / 10;
      say(`${C.yellow}${C.bold}${left} minutes left.${C.off} ${C.yellow}The meeting is saved and ends at ${meeting.caps.max_minutes}:00.${C.off}`);
      record(meeting, "grok", `${left} minutes left`, { kind: "note" });
      onWarn(left);
    }
    const why = c === "end" ? `${meeting.caps.max_minutes}-minute cap`
      : room.capHit ? room.capHit
      : meeting.caps.cost_cap != null && totals(meeting).billed >= meeting.caps.cost_cap ? "cost cap" : null;
    if (why) { record(meeting, "grok", `${why}: the meeting ended`, { kind: "note" }); leave(0, why); }
  }, 1000);

  const greeting = room.kind === "agent"
    ? `The ${mode === "voice" ? "call just connected" : "chat just started"}. Greet me in one short sentence and say in one more what the agent is working on right now.`
    : `The meeting just started. Greet me in one short sentence, give the goal and the agenda in one more${room.llms.length ? `, say who's here (${room.llms.map((l) => l.name).join(", ")})` : ""}, and ask what we're working on.`;
  process.stdin.setRawMode?.(true);
  process.stdin.resume();
  label(`call.people=${["grok", ...room.llms.map((l) => l.id)].join(",")}`, `call.agents=${(room.kind === "agent" ? [room.target.address] : room.agents.map((a) => a.address)).join(",")}`);
  startNote(title, meeting.agenda ?? []);

  const header = () => {
    say(`${C.bold}${room.kind === "agent" ? (mode === "voice" ? "On a call about " : "Chatting about ") : ""}${title}${C.off} ${C.dim}· ${providerName} ${mode === "voice" ? grok.model ?? "" : grok.chat_model ?? ""}${room.llms.length ? ` · with ${room.llms.map((l) => `${l.name} (${l.model}${l.effort ? ` ${l.effort}` : ""})`).join(", ")}` : ""}${C.off}`);
    for (const n of notes) say(`${C.yellow}${n}${C.off}`);
    if (settingsError) say(`${C.yellow}settings.json couldn't be read, so the defaults are used: ${settingsError}${C.off}`);
    say(`${C.dim}Ends at ${meeting.caps.max_minutes} minutes${meeting.caps.cost_cap != null ? `, or at ${dollars(meeting.caps.cost_cap)}` : ""}${room.llms.length ? `, or after ${meeting.caps.max_replies} replies` : ""}. ${keep ? "Saved" : "Its cost is saved (recording is off)"} to ${mset.folder ?? "~/Documents/Meetings"}.${C.off}`);
  };

  if (mode === "chat") {
    const chat = loadChat(providerName)({ apiKey, config: grok });
    chat.start({ instructions: room.instructions("chat", session), tools: room.tools });
    const show = {
      tool: (l) => say(`${C.dim}  ⚙ ${l}${C.off}`),
      reply: (text) => text && say(`${C.bold}Grok${C.off} ${text}`),
    };
    const queue = [];
    let busy = false;
    const pump = async () => {
      if (busy || leaving) return;
      busy = true;
      while (queue.length && !leaving) {
        const { text, greet } = queue.shift();
        const context = greet ? "" : toldLater.splice(0).join("\n");
        setSpeaking("grok");
        try {
          const r = await chatTurn({ chat, meeting, text, room, deps, show, greeting: greet, context });
          if (!r.tools.includes("give_turn")) { const follow = await autoTurn(r.text); if (follow) queue.unshift({ text: follow, greet: true }); }
        }
        catch (e) { say(`${C.red}${providerName}: ${e.message}${C.off}`); record(meeting, "grok", `Error: ${e.message}`, { kind: "note" }); }
        setSpeaking("");
      }
      busy = false;
    };
    tellGrok = (t) => toldLater.push(t);
    typing = "";
    header();
    say(`${C.dim}Type and press Enter. ctrl-c leaves.${C.off}`);
    process.stdin.on("data", (d) => {
      const k = d.toString();
      if (pending) { if (/^[yY]$/.test(k)) pending(true); else if (/^[nN]$/.test(k)) pending(false); else if (k === "\x03") leave(); return; }
      const r = feedLine(typing, k);
      typing = r.buf;
      for (const e of r.events) {
        if (e.type === "leave") return void leave();
        say(`${C.cyan}${C.bold}You${C.off}  ${e.text}`);
        const mins = Math.floor((Date.now() - meeting.startedAt) / 60000);
        queue.push({ text: warned ? `${e.text}\n\n(Meeting clock: ${mins} of ${meeting.caps.max_minutes} minutes used. Wrap up.)` : e.text });
      }
      process.stdout.write(`\r\x1b[2K${promptLine()}`);
      pump();
    });
    queue.push({ text: greeting, greet: true });
    pump();
    return;
  }

  // Voice.
  const provider = load(providerName)({ apiKey, config: grok });
  const rate = provider.rate;
  let muted = false, playingUntil = 0, connectedAt = null;
  const duplex = !!grok.duplex;   // true with headphones: you can talk over it
  const results = new Map();      // tool call id -> Promise of its output
  const sendText = (text) => { addGrokUsage(meeting, { text_inputs: 1 }); provider.sendText(text); };

  let speaker = null;
  const startSpeaker = () => {
    speaker = spawn("play", ["-q", "-t", "raw", "-r", String(rate), "-e", "signed", "-b", "16", "-c", "1", "-"], { stdio: ["pipe", "ignore", "ignore"] });
    speaker.stdin.on("error", () => {});
  };
  const stopSpeaking = () => { try { speaker?.kill(); } catch {} playingUntil = 0; startSpeaker(); };
  startSpeaker();

  const mic = spawn("rec", ["-q", "-t", "raw", "-r", String(rate), "-e", "signed", "-b", "16", "-c", "1", "-"], { stdio: ["ignore", "pipe", "pipe"] });
  let micError = "";
  mic.stderr.on("data", (d) => { micError += d; });
  mic.on("exit", (code) => { if (!leaving) say(`${C.red}The microphone stopped (${code}). ${micError.trim()}${C.off}`); });
  mic.stdout.on("data", (chunk) => { if (micOpen({ muted, duplex, playingUntil, now: Date.now() })) provider.sendAudio(chunk); });

  // What you say is shown and recorded once you've finished saying it, not as it grows; it's
  // finished when Grok starts answering. A late, longer repeat corrects the recorded line.
  const hearing = createHearing(
    (text) => { room.youSaid(); say(`${C.cyan}${C.bold}You${C.off}  ${text}`); return record(meeting, "you", text); },
    { update: (entry, text) => { if (entry) entry.text = text; } });
  let grokSaid = "";
  // Grok has the floor while its audio plays, unless a participant is thinking.
  const floor = setInterval(() => { if (!leaving && (speaking === "" || speaking === "grok" || speaking === null)) setSpeaking(Date.now() < playingUntil ? "grok" : ""); }, 300);
  stop = () => {
    hearing.flush();
    clearInterval(floor);
    try { mic.kill(); } catch {}
    try { speaker?.kill(); } catch {}
    provider.close();
    if (connectedAt) addGrokUsage(meeting, { audio_min: (Date.now() - connectedAt) / 60000 });
  };
  onWarn = (left) => sendText(`(Meeting clock: ${left} minutes left before the meeting ends. Say so in one short sentence and help me wrap up.)`);

  tellGrok = (t) => { addGrokUsage(meeting, { text_inputs: 1 }); provider.note(t); };
  const status = () => `${muted ? `${C.red}● muted${C.off}` : `${C.green}● listening${C.off}`}   ${C.dim}m mute · space stop reply · q leave${C.off}`;
  const setMuted = (value) => { muted = value; label(`call.muted=${muted ? 1 : 0}`); say(status()); };

  process.stdin.on("data", (d) => {
    const k = d.toString();
    if (pending && /^[yY]$/.test(k)) return pending(true);
    if (pending && /^[nN]$/.test(k)) return pending(false);
    if (k === "m" || k === "M") return setMuted(!muted);
    if (k === " ") { provider.interrupt(); stopSpeaking(); return; }
    if (k === "q" || k === "Q" || k === "\x03") return void leave();
  });

  header();
  say(`${C.dim}${duplex ? "Full duplex: use headphones." : "The mic pauses while Grok speaks, so it doesn't hear itself."}${C.off}`);
  say(status());
  say("");

  const connected = await provider.connect({
    instructions: room.instructions("voice", session),
    tools: room.tools,
    voice: grok.voice,
    on: {
      audio(buf) {
        hearing.flush();
        if (!speaker?.stdin.writable) return;
        speaker.stdin.write(buf);
        playingUntil = Math.max(playingUntil, Date.now()) + pcmMs(buf.length, rate);
      },
      transcript(role, text, item) {
        if (role === "user") return hearing.heard(text, item);
        hearing.flush();
        record(meeting, "grok", text, { spoken: true }); addGrokUsage(meeting, { turns: 1 }); room.grokReplied();
        say(`${C.bold}Grok${C.off} ${text}`);
        grokSaid = text;
      },
      toolCall({ id, name, args }) {
        hearing.flush();
        const l = room.label(name, args);
        record(meeting, "grok", `Grok is ${l}`, { kind: "note" });
        say(`${C.dim}  ⚙ ${l}${C.off}`);
        results.set(id, room.runTool(name, args, deps).catch((e) => ({ error: String(e?.message ?? e) })));
      },
      async replyDone({ toolCalls }) {
        const said = grokSaid;
        grokSaid = "";
        if (!toolCalls?.length) {
          const follow = await autoTurn(said);
          if (follow && !leaving) sendText(follow);
          return;
        }
        const outputs = await Promise.all(toolCalls.map(async (id) => ({ id, output: await (results.get(id) ?? { error: "lost" }) })));
        toolCalls.forEach((id) => results.delete(id));
        if (!leaving) provider.sendToolResults(outputs);
      },
      usage(u) { addGrokUsage(meeting, { input: u.input, output: u.output, cached: u.cached }); },
      speechStarted() { if (duplex && Date.now() < playingUntil) stopSpeaking(); },
      error(message) { say(`${C.red}${providerName}: ${message}${C.off}`); },
      closed(reason) { if (!leaving) { say(`${C.red}The call dropped: ${reason}${C.off}`); leave(1, "call dropped"); } },
    },
  }).then(() => true, (e) => { leaving = true; clearInterval(clockTimer); stop(); fail(`Couldn't connect to ${providerName}: ${e.message}`); return false; });
  if (!connected) return;
  connectedAt = Date.now();

  label("call.muted=0");
  sendText(greeting);
}

main().catch((e) => fail(String(e?.stack ?? e)));
