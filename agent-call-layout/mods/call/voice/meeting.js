// A meeting's record, in calls and in chats: what was said, what it cost, and the
// files it leaves in ~/Documents/Meetings/<date> <time> <template>/.
// Pure apart from writeMeeting, which takes its fs so tests can fake it.
import nodeFs from "node:fs";
import path from "node:path";

export const CSV_HEADER = "date,time,template,mode,participant,turns,tokens_in,tokens_out,audio_min,cost_usd,api_cost_usd,billed,length_s,ended_by,folder";

// mode: "voice" | "chat". about: { program, address, machine, cwd, where }.
// people: who was in it, for meeting.json ([{ name, role, model, effort }]). agenda: the template's items.
export function createMeeting({ template = "1:1", mode, about = null, startedAt = Date.now(), caps = {}, prices = {}, model = null, people = null, agenda = [], repos = [] }) {
  return {
    template, mode, about, startedAt, model, prices, people, repos,
    agenda: [...agenda], agendaDone: [],
    actionItems: 0,
    caps: { warn_minutes: caps.warn_minutes ?? 18, max_minutes: caps.max_minutes ?? 20, cost_cap: caps.cost_cap ?? null, max_replies: caps.max_replies ?? null, replies_per_message: caps.replies_per_message ?? null },
    entries: [],         // { at, who, text, spoken, kind: "say" | "note" }
    participants: {},    // key -> { name, label, turns, input, output, cached, audio_min, text_inputs, cost, api_cost, billed }
    endedAt: null, endedBy: null,
  };
}

// Something said. who: "you" | "grok" | another participant's key. kind "note" is the room's own line (a tool, the clock).
export function record(m, who, text, { at = Date.now(), spoken = false, kind = "say" } = {}) {
  const t = String(text ?? "").trim();
  if (!t) return;
  const entry = { at, who, text: t, spoken: !!spoken, kind };
  m.entries.push(entry);
  return entry;
}

export function participant(m, key, label, billed = true, name = label.replace(/ \(.*\)$/, "")) {
  return (m.participants[key] ??= { name, label, turns: 0, input: 0, output: 0, cached: 0, audio_min: 0, text_inputs: 0, cost: 0, api_cost: 0, billed });
}

// Grok's price for some usage, from config.json's prices.
export function grokCost(prices = {}, { mode, input = 0, cached = 0, output = 0, audio_min = 0, text_inputs = 0 }) {
  if (mode === "voice") return audio_min * (prices.voice_per_minute ?? 0) + text_inputs * (prices.voice_per_text_input ?? 0);
  const fresh = Math.max(0, input - cached);
  return (fresh * (prices.chat_input_per_million ?? 0) + cached * (prices.chat_cached_input_per_million ?? 0) + output * (prices.chat_output_per_million ?? 0)) / 1e6;
}

// Adds usage to Grok's line and prices the whole line again, so the sum is always from the totals.
// The write-up after a meeting is its own line, "Grok (write-up)", always at chat prices.
export function addGrokUsage(m, { turns = 0, input = 0, output = 0, cached = 0, audio_min = 0, text_inputs = 0 } = {}, { writeUp = false } = {}) {
  const mode = writeUp ? "chat" : m.mode;
  const p = writeUp ? participant(m, "grok-write-up", "Grok (write-up)", true, "Grok") : participant(m, "grok", m.mode === "voice" ? "Grok (voice)" : "Grok (chat)", true, "Grok");
  p.turns += turns; p.input += input; p.output += output; p.cached += cached; p.text_inputs += text_inputs;
  p.audio_min += audio_min;
  p.cost = p.api_cost = grokCost(m.prices, { mode, ...p });
  return p;
}

// A typing participant on your CLI login: $0 billed, and its cost at API rates when known
// (Claude reports it; others are estimated from tokens, or unknown).
export function addCliUsage(m, key, name, { input = 0, output = 0, cached = 0 } = {}, apiCost = null, turns = 1) {
  const p = participant(m, key, `${name} (CLI)`, false, name);
  p.turns += turns; p.input += input; p.output += output; p.cached += cached;
  if (apiCost != null) p.api_cost += apiCost; else p.unknown_cost = true;
  return p;
}

export const repliesOf = (m) => m.entries.filter((e) => e.kind === "say" && e.who !== "you").length;

export function totals(m) {
  const list = Object.values(m.participants);
  return {
    turns: list.reduce((s, p) => s + p.turns, 0),
    billed: list.reduce((s, p) => s + (p.billed ? p.cost : 0), 0),
    api: list.reduce((s, p) => s + p.api_cost, 0),
  };
}

// The 20-minute cap: "warn" from warn_minutes, "end" at max_minutes, else null.
export function capCheck(m, now = Date.now()) {
  const min = (now - m.startedAt) / 60000;
  if (min >= m.caps.max_minutes) return "end";
  if (min >= m.caps.warn_minutes) return "warn";
  return null;
}

export function end(m, endedBy = "you", at = Date.now()) {
  if (m.endedAt) return;
  m.endedAt = at;
  m.endedBy = endedBy;
}

// Formatting.
const pad = (n) => String(n).padStart(2, "0");
export const mmss = (ms) => { const s = Math.max(0, Math.floor(ms / 1000)); return `${pad(Math.floor(s / 60))}:${pad(s % 60)}`; };
export const day = (t) => { const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
export const clock = (t) => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
export const kTokens = (n) => (n < 1000 ? String(n) : n < 10000 ? `${(n / 1000).toFixed(1).replace(/\.0$/, "")}k` : `${Math.round(n / 1000)}k`);
export const dollars = (c) => `$${c > 0 && c < 0.1 ? c.toFixed(3) : c.toFixed(2)}`;
const length = (m) => (m.endedAt ?? Date.now()) - m.startedAt;
const name = (m, who) => (who === "you" ? "You" : who === "grok" ? "Grok" : m.participants[who]?.name ?? who);
const aboutLine = (a) => (!a ? "—" : a.address ? `${a.program} (${a.machine ?? "this Mac"} / ${a.address})` : a.repos?.length ? `${a.repos.join(", ")}` : a.topic ?? "—");

// The meeting's folder name. ":" and "/" can't be in a Finder name, so they become "-".
export function folderName(m) {
  const d = new Date(m.startedAt);
  return `${day(m.startedAt)} ${pad(d.getHours())}-${pad(d.getMinutes())} ${m.template.replace(/[:/]/g, "-")}`;
}

export function transcriptMd(m) {
  const lines = [
    `# Transcript · ${m.template} · ${day(m.startedAt)} · ${mmss(length(m))}`,
    "",
    `**About:** ${aboutLine(m.about)} · **Mode:** ${m.mode} · **Started:** ${clock(m.startedAt)}`,
    "",
  ];
  for (const e of m.entries) {
    const at = mmss(e.at - m.startedAt);
    const [first, ...rest] = e.text.split("\n");
    if (e.kind === "note") lines.push(`- *${at} · ${e.text.replace(/\n/g, " ")}*`);
    else lines.push(`- **${at} ${name(m, e.who)}${e.spoken ? " 🔊" : ""}:** ${first}`, ...rest.map((l) => (l.trim() ? `  ${l}` : "")));
  }
  if (!m.entries.length) lines.push("Nothing was said.");
  lines.push("");
  return lines.join("\n");
}

export function costMd(m) {
  const t = totals(m);
  const rows = Object.values(m.participants).map((p) => {
    const tokens = p.input || p.output ? `${kTokens(p.input)} / ${kTokens(p.output)}` : "—";
    const audio = m.mode === "voice" && p.audio_min ? p.audio_min.toFixed(1) : "—";
    const cost = p.billed ? dollars(p.cost) : p.unknown_cost && !p.api_cost ? "unknown at API rates · $0 on your plan" : `${p.unknown_cost ? "~" : ""}${dollars(p.api_cost)} at API rates · $0 on your plan`;
    return `| ${p.label} | ${p.turns} | ${tokens} | ${audio} | ${cost} |`;
  });
  return [
    `# Cost · ${m.template} · ${day(m.startedAt)} · ${mmss(length(m))}`,
    "",
    "| Participant | Turns | Tokens in / out | Audio min | Cost |",
    "|---|---|---|---|---|",
    ...rows,
    `| **Total** | ${t.turns} | | | **${dollars(t.billed)} billed · ${dollars(t.api)} at API rates** |`,
    "",
    `Agenda: ${m.agenda.length ? `${m.agendaDone.length} of ${m.agenda.length} done` : "none"} · Action items: ${m.actionItems} · Ended by: ${m.endedBy ?? "you"}`,
    "",
  ].join("\n");
}

export function meetingJson(m, folder = null) {
  return JSON.stringify({
    template: m.template,
    mode: m.mode,
    started: new Date(m.startedAt).toISOString(),
    ended: m.endedAt ? new Date(m.endedAt).toISOString() : null,
    length_s: Math.round(length(m) / 1000),
    ended_by: m.endedBy,
    about: m.about,
    participants: m.people ?? [{ name: "You", role: "you" }, { name: "Grok", role: "host", provider: "grok", model: m.model, mode: m.mode }],
    repos: m.repos,
    agenda: m.agenda.map((item) => ({ item, done: m.agendaDone.includes(item) })),
    action_items: m.actionItems,
    caps: m.caps,
    prices: m.prices,
    turns: totals(m).turns,
    cost: Object.fromEntries(Object.entries(m.participants).map(([k, p]) => [k, { turns: p.turns, tokens_in: p.input, tokens_out: p.output, audio_min: +p.audio_min.toFixed(2), billed_usd: p.billed ? +p.cost.toFixed(6) : 0, api_usd: +p.api_cost.toFixed(6) }])),
    folder,
  }, null, 2) + "\n";
}

const csvCell = (v) => { const s = v == null ? "" : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };

export function costRows(m, folder = "", only = null) {
  const d = new Date(m.startedAt);
  return Object.entries(m.participants).filter(([k]) => !only || only.includes(k)).map(([, p]) => [
    day(m.startedAt), `${pad(d.getHours())}:${pad(d.getMinutes())}`, m.template, m.mode, p.label, p.turns, p.input, p.output,
    p.audio_min ? p.audio_min.toFixed(2) : 0, p.billed ? p.cost.toFixed(6) : 0, p.api_cost.toFixed(6), p.billed ? "yes" : "no",
    Math.round(length(m) / 1000), m.endedBy ?? "you", folder,
  ].map(csvCell).join(","));
}

export const expandHome = (p, home = process.env.HOME ?? "") => (p.startsWith("~/") ? path.join(home, p.slice(2)) : p);

// Writes transcript.md (unless recording is off), cost.md and meeting.json, and appends to costs.csv.
// Returns the folder.
export function writeMeeting(m, { root, fs = nodeFs, record: keep = true } = {}) {
  fs.mkdirSync(root, { recursive: true });
  let folder = path.join(root, folderName(m));
  for (let n = 2; fs.existsSync(folder); n++) folder = path.join(root, `${folderName(m)} (${n})`);
  fs.mkdirSync(folder, { recursive: true });
  if (keep) fs.writeFileSync(path.join(folder, "transcript.md"), transcriptMd(m));
  fs.writeFileSync(path.join(folder, "cost.md"), costMd(m));
  fs.writeFileSync(path.join(folder, "meeting.json"), meetingJson(m, folder));
  const csv = path.join(root, "costs.csv");
  appendCosts(m, csv, costRows(m, path.basename(folder)), fs);
  return folder;
}

function appendCosts(m, csv, rows, fs) {
  const fresh = !fs.existsSync(csv) || !fs.readFileSync(csv, "utf8").trim();
  if (rows.length) fs.appendFileSync(csv, (fresh ? CSV_HEADER + "\n" : "") + rows.join("\n") + "\n");
}

// After the write-up: its files, then cost.md and meeting.json again with its line, and its row in costs.csv.
export function writeWriteUp(m, folder, files, { root, fs = nodeFs } = {}) {
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(folder, name), text.endsWith("\n") ? text : text + "\n");
  if (files["action-items.md"]) m.actionItems = (files["action-items.md"].match(/^\s*- \[ \]/gm) ?? []).length;
  fs.writeFileSync(path.join(folder, "cost.md"), costMd(m));
  fs.writeFileSync(path.join(folder, "meeting.json"), meetingJson(m, folder));
  appendCosts(m, path.join(root, "costs.csv"), costRows(m, path.basename(folder), ["grok-write-up"]), fs);
}
