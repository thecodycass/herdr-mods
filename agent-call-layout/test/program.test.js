// End to end: agent-call.js --chat, run for real against a fake `hc`, a fake Keychain and
// a fake xAI server on localhost. Nothing leaves this machine and nothing costs money.
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PROGRAM = fileURLToPath(new URL("../mods/call/voice/agent-call.js", import.meta.url));
const DEFAULTS = JSON.parse(fs.readFileSync(new URL("../mods/call/voice/config.json", import.meta.url), "utf8"));
const PRICES = DEFAULTS.grok.prices;

// A fake xAI Responses endpoint. replies: one per request, in order.
async function fakeXai(replies) {
  const requests = [];
  const server = http.createServer((req, res) => {
    let body = "";
    req.on("data", (d) => { body += d; });
    req.on("end", () => {
      requests.push({ auth: req.headers.authorization, body: JSON.parse(body) });
      const r = replies.shift() ?? { output: [{ type: "message", content: [{ type: "output_text", text: "(no more replies)" }] }] };
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ id: `r${requests.length}`, usage: { input_tokens: 2000, output_tokens: 100 }, ...r }));
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return { url: `http://127.0.0.1:${server.address().port}/v1/responses`, requests, close: () => server.close() };
}
const say = (text) => ({ output: [{ type: "message", content: [{ type: "output_text", text }] }] });
const callTool = (name, args) => ({ output: [{ type: "function_call", call_id: "call-1", name, arguments: JSON.stringify(args) }] });

// A folder with fake `hc` and `security`, a config pointing at the fake server, and a Meetings folder.
function sandbox(url, meetings = {}, llms = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "agent-call-"));
  const bin = path.join(dir, "bin");
  fs.mkdirSync(bin);
  const log = path.join(dir, "hc.log");
  fs.writeFileSync(path.join(bin, "hc"), `#!/usr/bin/env node
const a = process.argv.slice(2);
require("fs").appendFileSync(${JSON.stringify(log)}, JSON.stringify(a) + "\\n");
if (a[0] === "get") console.log(JSON.stringify({ cwd: "/work/proj", status: { app: "claude-code" }, labels: { where: "proj / 1" } }));
else if (a[0] === "read") console.log("SCREEN: running the tests");
`, { mode: 0o755 });
  fs.writeFileSync(path.join(bin, "security"), "#!/bin/sh\necho TESTKEY\n", { mode: 0o755 });
  const config = path.join(dir, "config.json");
  fs.writeFileSync(config, JSON.stringify({ ...DEFAULTS, provider: "grok", grok: { chat_model: "grok-test", chat_url: url, prices: PRICES }, meetings: { ...DEFAULTS.meetings, folder: path.join(dir, "Meetings"), write_up: false, ...meetings }, llms: { ...DEFAULTS.llms, ...llms } }));
  const repos = path.join(dir, "repos.json");
  const proj = path.join(dir, "proj");
  fs.mkdirSync(proj);
  fs.writeFileSync(repos, JSON.stringify({ repos: [{ name: "proj", github: "me/proj", locations: [{ machine: null, path: proj }] }, { name: "far", github: null, locations: [{ machine: "pc2", path: "/home/pc2/far" }] }] }));
  return { dir, bin, log, config, repos, proj, meetings: path.join(dir, "Meetings"), hcCalls: () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []) };
}

function start(box, args = ["t9", "--chat"], extra = {}) {
  // Everything the program touches is in the sandbox: config, Meetings (templates, settings) and repos.json.
  const env = { ...process.env, PATH: `${box.bin}:${process.env.PATH}`, AGENT_CALL_CONFIG: box.config, MEETINGS_HOME: box.meetings, REPOS_FILE: box.repos, AGENT_CALL_CLOSE_MS: "100" };
  delete env.HC_TERMINAL_ID;
  Object.assign(env, { SCRATCHPAD_DIR: path.join(box.dir, "Scratchpad") }, extra);
  const child = spawn(process.execPath, [PROGRAM, ...args], { env, stdio: ["pipe", "pipe", "pipe"] });
  let out = "";
  child.stdout.on("data", (d) => { out += d; });
  child.stderr.on("data", (d) => { out += d; });
  const exited = new Promise((resolve) => child.on("exit", resolve));
  const until = async (re, ms = 8000) => {
    for (const t0 = Date.now(); !re.test(out.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "")); ) {
      if (Date.now() - t0 > ms) throw new Error(`timed out waiting for ${re}\n---\n${out}`);
      await new Promise((r) => setTimeout(r, 25));
    }
  };
  return { child, until, exited, type: (s) => child.stdin.write(s), out: () => out };
}

const folders = (root) => fs.readdirSync(root).filter((f) => !["costs.csv", "Templates", "settings.json"].includes(f));

async function handOff(answer) {
  const xai = await fakeXai([say("Hi. It's running the tests."), callTool("send_to_agent", { note: "Run the tests first" }), say("Done.")]);
  const box = sandbox(xai.url);
  try {
    const p = start(box);
    await p.until(/Hi\. It's running the tests\./);
    p.type("tell it to run the tests\r");
    await p.until(/Send this to Claude Code \(proj \/ 1\)\?/);
    assert.equal(box.hcCalls().filter((c) => c[0] === "send").length, 0, "nothing sent before the keypress");
    p.type(answer);
    await p.until(/Done\./);
    p.type("\x03");
    assert.equal(await p.exited, 0);
    return { xai, box, out: p.out() };
  } finally { xai.close(); }
}

test("chat: Y sends the note to the agent, and the meeting is saved", async () => {
  const { xai, box } = await handOff("y");
  try {
    assert.deepEqual(box.hcCalls().filter((c) => c[0] === "send"), [["send", "t9", "Run the tests first"]]);
    assert.ok(xai.requests.every((r) => r.auth === "Bearer TESTKEY"));
    assert.equal(xai.requests[0].body.model, "grok-test");
    assert.match(xai.requests[0].body.input[0].content, /SCREEN: running the tests/);
    assert.deepEqual(JSON.parse(xai.requests[2].body.input[0].output), { sent: true });

    const [folder] = folders(box.meetings);
    assert.match(folder, /^\d{4}-\d\d-\d\d \d\d-\d\d 1-1$/);
    const dir = path.join(box.meetings, folder);
    const transcript = fs.readFileSync(path.join(dir, "transcript.md"), "utf8");
    assert.match(transcript, /^# Transcript · 1:1 · /);
    assert.match(transcript, /\*\*Mode:\*\* chat/);
    assert.match(transcript, / Grok:\*\* Hi\. It's running the tests\./);
    assert.match(transcript, / You:\*\* tell it to run the tests/);
    assert.match(transcript, /Grok is drafting a note/);
    assert.match(transcript, /Y: send the note/);
    const cost = fs.readFileSync(path.join(dir, "cost.md"), "utf8");
    // 3 requests of 2000 in / 100 out, at the configured prices; 2 replies (the greeting and the answer).
    const expected = (6000 * PRICES.chat_input_per_million + 300 * PRICES.chat_output_per_million) / 1e6;
    assert.match(cost, new RegExp(`\\| Grok \\(chat\\) \\| 2 \\| 6k / 300 \\| — \\| \\$${expected.toFixed(3).replace(".", "\\.")} \\|`));
    assert.match(cost, /Ended by: you/);
    const meeting = JSON.parse(fs.readFileSync(path.join(dir, "meeting.json"), "utf8"));
    assert.equal(meeting.mode, "chat");
    assert.equal(meeting.ended_by, "you");
    const csv = fs.readFileSync(path.join(box.meetings, "costs.csv"), "utf8").trim().split("\n");
    assert.equal(csv.length, 2);
    assert.match(csv[1], new RegExp(`,1:1,chat,Grok \\(chat\\),2,6000,300,0,${expected.toFixed(6)},`));
  } finally { fs.rmSync(box.dir, { recursive: true, force: true }); }
});

test("chat: N sends nothing, and Grok is told so", async () => {
  const { xai, box } = await handOff("n");
  try {
    assert.equal(box.hcCalls().filter((c) => c[0] === "send").length, 0);
    assert.equal(JSON.parse(xai.requests[2].body.input[0].output).sent, false);
    const [folder] = folders(box.meetings);
    assert.match(fs.readFileSync(path.join(box.meetings, folder, "transcript.md"), "utf8"), /N: don't send the note/);
  } finally { fs.rmSync(box.dir, { recursive: true, force: true }); }
});

test("chat: at the cap it warns, then saves and ends by itself", async () => {
  const xai = await fakeXai([say("Hi.")]);
  // A 3-second meeting with a warning at 1.5 seconds stands in for 20 and 18 minutes.
  const box = sandbox(xai.url, { warn_minutes: 0.025, max_minutes: 0.05 });
  try {
    const p = start(box);
    await p.until(/Hi\./);
    await p.until(/minutes left/, 5000);
    assert.equal(await Promise.race([p.exited, new Promise((r) => setTimeout(() => r("still running"), 10000))]), 0);
    const [folder] = folders(box.meetings);
    const meeting = JSON.parse(fs.readFileSync(path.join(box.meetings, folder, "meeting.json"), "utf8"));
    assert.equal(meeting.ended_by, "0.05-minute cap");
    assert.ok(meeting.length_s >= 3 && meeting.length_s <= 5, `length ${meeting.length_s}`);
    assert.match(fs.readFileSync(path.join(box.meetings, folder, "cost.md"), "utf8"), /Ended by: 0\.05-minute cap/);
  } finally { xai.close(); fs.rmSync(box.dir, { recursive: true, force: true }); }
});

test("chat: hanging up (as Leave and hc kill do) still saves the meeting", async () => {
  const xai = await fakeXai([say("Hi.")]);
  const box = sandbox(xai.url);
  try {
    const p = start(box);
    await p.until(/Hi\./);
    p.child.kill("SIGHUP");
    await p.exited;
    assert.equal(folders(box.meetings).length, 1);
  } finally { xai.close(); fs.rmSync(box.dir, { recursive: true, force: true }); }
});

// Fake claude and codex CLIs that log how they were run and answer like the real ones do.
function fakeLlms(box) {
  const log = path.join(box.dir, "llm.log");
  fs.writeFileSync(path.join(box.bin, "claude"), `#!/usr/bin/env node
let input = ""; process.stdin.on("data", (d) => input += d); process.stdin.on("end", () => {
  require("fs").appendFileSync(${JSON.stringify(log)}, JSON.stringify({ who: "claude", args: process.argv.slice(2), cwd: process.cwd(), prompt: input }) + "\\n");
  console.log(JSON.stringify({ result: "Pin the needs-you column so it never scrolls away.", is_error: false, total_cost_usd: 0.03, usage: { input_tokens: 10, cache_read_input_tokens: 5000, cache_creation_input_tokens: 0, output_tokens: 40 } }));
});
`, { mode: 0o755 });
  fs.writeFileSync(path.join(box.bin, "codex"), `#!/usr/bin/env node
const a = process.argv.slice(2);
require("fs").appendFileSync(${JSON.stringify(log)}, JSON.stringify({ who: "codex", args: a.slice(0, -1), cwd: process.cwd(), prompt: a.at(-1) }) + "\\n");
console.log(JSON.stringify({ type: "item.completed", item: { type: "agent_message", text: "Group agents by repo, with a header for each machine." } }));
console.log(JSON.stringify({ type: "turn.completed", usage: { input_tokens: 8000, cached_input_tokens: 6000, output_tokens: 60 } }));
`, { mode: 0o755 });
  return () => (fs.existsSync(log) ? fs.readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []);
}

test("Brainstorm: Grok gives Claude and Codex turns; they answer read-only and their cost is logged", async () => {
  const xai = await fakeXai([
    say("Hi. Brainstorm about proj with Claude and Codex."),
    callTool("give_turn", { participant: "claude", ask: "One idea for the board?" }),
    callTool("give_turn", { participant: "codex", ask: "Challenge that." }),
    say("Claude wants the column pinned; Codex wants repo groups."),
  ]);
  const box = sandbox(xai.url);
  const llmCalls = fakeLlms(box);
  try {
    const p = start(box, ["--template", "Brainstorm", "--repo", "proj", "--repo", "nope", "--llm", "claude", "--llm", "codex", "--llm", "gemini", "--note", "Meeting · 2026-12-07 22-10 Brainstorm"], { HC_TERMINAL_ID: "t5" });
    await p.until(/Hi\. Brainstorm/);
    assert.match(p.out(), /Not in repos\.json, so left out: nope/);
    assert.match(p.out(), /Left out: Gemini \(not installed\)/);
    p.type("ideas for the board?\r");
    await p.until(/Codex wants repo groups/, 15000);
    p.type("\x03");
    assert.equal(await p.exited, 0);

    const calls = llmCalls();
    assert.deepEqual(calls.map((c) => c.who), ["claude", "codex"]);
    assert.deepEqual(calls[0].args, ["-p", "--output-format", "json", "--model", "claude-sonnet-5-5", "--effort", "medium", "--tools", "Read,Grep,Glob", "--no-session-persistence", "--strict-mcp-config", "--disable-slash-commands"]);
    assert.ok(calls[1].args.includes("read-only") && calls[1].args.includes("gpt-6.1-sol"));
    assert.deepEqual(calls.map((c) => fs.realpathSync(c.cwd)), [fs.realpathSync(box.proj), fs.realpathSync(box.proj)], "they run in the repo's folder on this Mac");
    assert.match(calls[0].prompt, /Developer: ideas for the board\?/);
    assert.match(calls[1].prompt, /Claude: Pin the needs-you column/);
    assert.deepEqual(xai.requests[0].body.tools.map((t) => t.name), ["give_turn", "agenda_done", "read_file"]);
    assert.match(xai.requests[0].body.input[0].content, /Claude \(id "claude"\), Codex \(id "codex"\)/);

    const [folder] = folders(box.meetings);
    assert.match(folder, / Brainstorm$/);
    const dir = path.join(box.meetings, folder);
    const transcript = fs.readFileSync(path.join(dir, "transcript.md"), "utf8");
    assert.match(transcript, / Claude:\*\* Pin the needs-you column/);
    assert.match(transcript, /\*\*About:\*\* proj · \*\*Mode:\*\* chat/);
    assert.match(transcript, / Codex:\*\* Group agents by repo/);
    const cost = fs.readFileSync(path.join(dir, "cost.md"), "utf8");
    assert.match(cost, /\| Claude \(CLI\) \| 1 \| 5k \/ 40 \| — \| \$0\.030 at API rates · \$0 on your plan \|/);
    assert.match(cost, /\| Codex \(CLI\) \| 1 \| 8k \/ 60 \| — \| \$0\.005 at API rates · \$0 on your plan \|/);
    assert.match(cost, /Agenda: 0 of 5 done/);
    const meeting = JSON.parse(fs.readFileSync(path.join(dir, "meeting.json"), "utf8"));
    assert.deepEqual(meeting.participants.map((x) => [x.name, x.model ?? null, x.effort ?? null]), [["You", null, null], ["Grok", "grok-test", null], ["Claude", "claude-sonnet-5-5", "medium"], ["Codex", "gpt-6.1-sol", "medium"]]);
    assert.deepEqual(meeting.repos, ["proj"]);
    const csv = fs.readFileSync(path.join(box.meetings, "costs.csv"), "utf8").trim().split("\n");
    assert.deepEqual(csv.slice(1).map((r) => r.split(",")[4]), ["Grok (chat)", "Claude (CLI)", "Codex (CLI)"]);

    // The tiles: who's in it, and who has the floor as it goes.
    const labels = box.hcCalls().filter((c) => c[0] === "label" && c[1] === "t5").flatMap((c) => c.slice(2));
    assert.ok(labels.includes("call.people=grok,claude,codex"));
    const floor = labels.filter((l) => l.startsWith("call.speaking="));
    assert.ok(["call.speaking=grok", "call.speaking=claude", "call.speaking=codex"].every((l) => floor.includes(l)), floor.join(" "));
    assert.equal(floor.at(-1), "call.speaking=");
    // The Scratch Pad note: made at the start for your notes, with the meeting's folder added at the end.
    const note = fs.readFileSync(path.join(box.dir, "Scratchpad", "Meeting · 2026-12-07 22-10 Brainstorm.md"), "utf8");
    assert.match(note, /^# Brainstorm · proj\n\nAgenda: Goal · Ideas · Challenge them · Pick · Action items\n\n## Notes\n/);
    assert.ok(note.trim().endsWith(`Meeting folder: ${dir}`), note);
    assert.match(csv[2], /,0,0\.030000,no,/);
  } finally { xai.close(); fs.rmSync(box.dir, { recursive: true, force: true }); }
});

test("the write-up: Grok fills the template's files after the meeting, costed on its own line", async () => {
  const files = { "summary.md": "# 1:1 · Board · today", "action-items.md": "# Action items · 1:1 · today\n\n## proj\n- [ ] Pin it — owner: you\n- [ ] Group it — owner: you" };
  const xai = await fakeXai([say("Hi."), say("Noted."), say(JSON.stringify({ files }))]);
  const box = sandbox(xai.url, { write_up: true });
  try {
    const p = start(box, ["--template", "1-1", "--repo", "proj", "--chat", "--note", "Meeting · today 1-1"]);
    await p.until(/Hi\./);
    p.type("pin the column\r");
    await p.until(/Noted\./);
    p.type("\x03");
    assert.equal(await p.exited, 0);
    const dir = path.join(box.meetings, folders(box.meetings)[0]);
    assert.equal(fs.readFileSync(path.join(dir, "summary.md"), "utf8"), "# 1:1 · Board · today\n");
    const cost = fs.readFileSync(path.join(dir, "cost.md"), "utf8");
    assert.match(cost, /\| Grok \(write-up\) \| 1 \| 2k \/ 100 \|/);
    assert.match(cost, /Action items: 2/);
    // The action items go into the meeting's Scratch Pad note too, under one heading.
    const note = fs.readFileSync(path.join(box.dir, "Scratchpad", "Meeting · today 1-1.md"), "utf8");
    assert.match(note, /## Action items\n\n## proj\n- \[ \] Pin it — owner: you\n- \[ \] Group it — owner: you\n/);
    assert.doesNotMatch(note, /# Action items · 1:1/);
    assert.match(xai.requests[2].body.input[1].content, /<format file="summary.md">/);
    const csv = fs.readFileSync(path.join(box.meetings, "costs.csv"), "utf8").trim().split("\n");
    assert.deepEqual(csv.slice(1).map((r) => r.split(",")[4]), ["Grok (chat)", "Grok (write-up)"]);
  } finally { xai.close(); fs.rmSync(box.dir, { recursive: true, force: true }); }
});

test("recording off: no transcript or write-up, but the cost is still logged", async () => {
  const xai = await fakeXai([say("Hi.")]);
  const box = sandbox(xai.url, { record: false, write_up: true });
  try {
    const p = start(box, ["--template", "1-1", "--chat"]);
    await p.until(/Hi\./);
    p.type("\x03");
    await p.exited;
    const dir = path.join(box.meetings, folders(box.meetings)[0]);
    assert.deepEqual(fs.readdirSync(dir).sort(), ["cost.md", "meeting.json"]);
    assert.equal(xai.requests.length, 1, "no write-up request");
    assert.ok(fs.existsSync(path.join(box.meetings, "costs.csv")));
  } finally { xai.close(); fs.rmSync(box.dir, { recursive: true, force: true }); }
});

test("the cost cap ends the meeting", async () => {
  const xai = await fakeXai([say("Hi.")]);
  const box = sandbox(xai.url, { cost_cap: 0.001 });   // the greeting alone costs more
  try {
    const p = start(box, ["--template", "1-1", "--chat"]);
    assert.equal(await Promise.race([p.exited, new Promise((r) => setTimeout(() => r("still running"), 10000))]), 0);
    const meeting = JSON.parse(fs.readFileSync(path.join(box.meetings, folders(box.meetings)[0], "meeting.json"), "utf8"));
    assert.equal(meeting.ended_by, "cost cap");
  } finally { xai.close(); fs.rmSync(box.dir, { recursive: true, force: true }); }
});

test("Grok asks Claude in words without handing over: Claude gets the turn anyway, and Grok hears the answer", async () => {
  const xai = await fakeXai([
    say("Hi."),
    say("A thin proxy could work. Claude, what would you add?"),
    say("Claude wants the gateway instead. Next item."),
  ]);
  const box = sandbox(xai.url);
  const llmCalls = fakeLlms(box);
  try {
    const p = start(box, ["--template", "Brainstorm", "--repo", "proj", "--llm", "claude", "--llm", "codex"]);
    await p.until(/Hi\./);
    p.type("ideas?\r");
    await p.until(/Claude wants the gateway instead/, 15000);
    p.type("\x03");
    assert.equal(await p.exited, 0);
    assert.deepEqual(llmCalls().map((c) => c.who), ["claude"]);
    assert.match(llmCalls()[0].prompt, /Grok asks you: A thin proxy could work\. Claude, what would you add\?/);
    assert.match(JSON.stringify(xai.requests[2].body.input), /Claude answered in the chat: Pin the needs-you column/);
    const transcript = fs.readFileSync(path.join(box.meetings, folders(box.meetings)[0], "transcript.md"), "utf8");
    assert.match(transcript, /Grok asked Claude without handing over, so Claude gets the turn/);
  } finally { xai.close(); fs.rmSync(box.dir, { recursive: true, force: true }); }
});

test("a reaction is recorded against whoever spoke last and passed to Grok with your next message", async () => {
  const { addReaction } = await import("../mods/call/voice/reactions.js");
  const xai = await fakeXai([say("Hi. Use the MCP gateway."), say("Glad you like it.")]);
  const box = sandbox(xai.url);
  const env = { HERDR_APP_HOME: path.join(box.dir, "app") };
  try {
    const p = start(box, ["--template", "1-1", "--repo", "proj", "--chat"], { HC_TERMINAL_ID: "t7", ...env });
    await p.until(/Hi\. Use the MCP gateway\./);
    addReaction("t7", "👍", { env });
    await p.until(/You reacted 👍 to Grok/);
    p.type("go on\r");
    await p.until(/Glad you like it\./);
    p.type("\x03");
    assert.equal(await p.exited, 0);
    assert.match(JSON.stringify(xai.requests[1].body.input), /The developer reacted 👍 \(Like\) to Grok: \\"Hi\. Use the MCP gateway\.\\"/);
    const labels = box.hcCalls().filter((c) => c[0] === "label" && c[1] === "t7").flatMap((c) => c.slice(2));
    assert.ok(labels.some((l) => /^call\.reaction=👍\|grok\|\d+$/.test(l)), labels.join(" "));
    const dir = path.join(box.meetings, folders(box.meetings)[0]);
    const transcript = fs.readFileSync(path.join(dir, "transcript.md"), "utf8");
    assert.match(transcript, /You reacted 👍 to Grok: "Hi\. Use the MCP gateway\."/);
    assert.match(transcript, / You:\*\* go on\n/, "the reaction isn't part of what you said");
    assert.equal(fs.existsSync(path.join(env.HERDR_APP_HOME, "data", "call", "reactions", "t7.jsonl")), false, "cleaned up");
  } finally { xai.close(); fs.rmSync(box.dir, { recursive: true, force: true }); }
});
