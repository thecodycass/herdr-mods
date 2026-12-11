import { test } from "node:test";
import assert from "node:assert/strict";
import { templateRoom, roomTool, participantPrompt, similarity, agentsIn } from "../mods/call/voice/room.js";
import { createMeeting, record, costMd, totals } from "../mods/call/voice/meeting.js";
import { buildCommand, parseOutput, askLlm } from "../mods/call/voice/llm.js";
import { parseWriteUp, writeUp, writeUpPrompt } from "../mods/call/voice/writeup.js";

const TEMPLATE = { name: "Brainstorm", about: "ideas", voice: false, agenda: ["Goal", "Ideas", "Pick"], writes: [] };
const REPOS = [{ name: "herdr-mods", github: "a/herdr-mods", locations: [{ machine: null, path: "/Users/me/herdr-mods" }, { machine: "pc2", path: "/home/pc2/herdr-mods" }] }, { name: "tide-tables", github: null, locations: [{ machine: "pc2", path: "/home/pc2/tide-tables" }] }];
const AGENTS = [{ address: "pc2/t1c", program: "Claude Code", cwd: "/home/pc2/tide-tables", where: "tide-tables / 1", repo: "tide-tables" }];
const LLMS = [{ id: "claude", name: "Claude", kind: "claude", model: "claude-sonnet-5-5", effort: "medium" }, { id: "codex", name: "Codex", kind: "codex", model: "gpt-6.2-sol", effort: "medium" }];

function room(limits = {}) {
  const meeting = createMeeting({ template: "Brainstorm", mode: "chat", agenda: TEMPLATE.agenda, prices: { chat_input_per_million: 1, chat_output_per_million: 1 } });
  return templateRoom({ template: TEMPLATE, repos: REPOS, agents: AGENTS, llms: LLMS, limits, meeting, home: "/Users/me" });
}
// A fake participant: answers in order from a list, records what it was asked.
function fakeDeps(answers, extra = {}) {
  const asked = [], hcCalls = [];
  let n = 0;
  return {
    asked, hcCalls,
    deps: {
      ask: async (llm, prompt, cwd, machine = null) => { asked.push({ id: llm.id, prompt, cwd, machine }); const a = answers[n++ % answers.length]; return typeof a === "string" ? { text: a, usage: { input: 1000, output: 50, cached: 0 }, api_cost: llm.id === "claude" ? 0.02 : null } : a; },
      hc: async (args) => { hcCalls.push(args); return { code: 0, stdout: "OUT", stderr: "" }; },
      confirm: async () => false,
      ...extra,
    },
  };
}
const IDEAS = ["Pin the needs-you column so it never scrolls away.", "Group agents by repo with a header per machine.", "Show sub-agents folded under their parent agent.", "Color the border by how long an agent has waited.", "Add a keyboard shortcut to jump to the next blocked agent.", "Show the cost of each agent today in its card."];

test("only Grok gives turns, to participants in the room, and they run where a repo is on this Mac", async () => {
  const r = room(), f = fakeDeps(IDEAS);
  const out = await roomTool(r, "give_turn", { participant: "Claude", ask: "challenge this" }, f.deps);
  assert.equal(out.reply, IDEAS[0]);
  assert.equal(f.asked[0].cwd, "/Users/me/herdr-mods");
  assert.match(f.asked[0].prompt, /Grok asks you: challenge this/);
  assert.match(f.asked[0].prompt, /you only read/i);
  assert.ok((await roomTool(r, "give_turn", { participant: "gemini", ask: "x" }, f.deps)).error);
  assert.equal(f.asked.length, 1);
});

test("at most 4 participant replies per message of yours, then the room waits for you", async () => {
  const r = room(), f = fakeDeps(IDEAS);
  for (let i = 0; i < 4; i++) assert.ok((await roomTool(r, "give_turn", { participant: i % 2 ? "codex" : "claude", ask: "more" }, f.deps)).reply);
  const fifth = await roomTool(r, "give_turn", { participant: "claude", ask: "more" }, f.deps);
  assert.match(fifth.error, /Wait for the developer/);
  assert.equal(f.asked.length, 4, "the fifth never ran");
  r.youSaid();
  assert.ok((await roomTool(r, "give_turn", { participant: "claude", ask: "more" }, f.deps)).reply);
});

test("participants run on pc2 when a picked repo's folder isn't on this Mac", async () => {
  const meeting = createMeeting({ mode: "chat", agenda: ["Goal"] });
  const r = templateRoom({ template: TEMPLATE, repos: REPOS, llms: LLMS, meeting, home: "/Users/me", exists: () => false });
  assert.deepEqual(r.place, { machine: "pc2", path: "/home/pc2/herdr-mods", repo: "herdr-mods" });
  const f = fakeDeps(["An idea from pc2."]);
  r.youSaid();
  await roomTool(r, "give_turn", { participant: "claude", ask: "read it" }, f.deps);
  assert.deepEqual([f.asked[0].cwd, f.asked[0].machine], ["/home/pc2/herdr-mods", "pc2"]);
  assert.match(f.asked[0].prompt, /on pc2, the herdr-mods repo/);
});

test("participants run in the home folder when no repo is picked", async () => {
  const meeting = createMeeting({ mode: "chat", agenda: ["Goal"] });
  const r = templateRoom({ template: TEMPLATE, repos: [], llms: LLMS, meeting, home: "/Users/me" });
  assert.deepEqual([r.cwd, r.place.machine], ["/Users/me", null]);
});

test("Grok can point a turn at another repo, which runs where that repo is", async () => {
  const r = room(), f = fakeDeps(["Read tide-tables."]);
  r.youSaid();
  await roomTool(r, "give_turn", { participant: "codex", ask: "look", repo: "tide-tables" }, f.deps);
  assert.deepEqual([f.asked[0].cwd, f.asked[0].machine], ["/home/pc2/tide-tables", "pc2"]);
  assert.ok((await roomTool(r, "give_turn", { participant: "codex", ask: "x", repo: "nope" }, f.deps)).error);
});

test("a turn on another machine goes through hc exec, in a login shell, with the prompt on stdin", () => {
  const c = buildCommand(LLMS[0], "PROMPT", "/home/pc2/tide-tables", "pc2");
  assert.equal(c.cmd, "hc");
  assert.deepEqual(c.args.slice(0, 8), ["exec", "--on", "pc2", "--cwd", "/home/pc2/tide-tables", "--timeout", "180", "-i"]);
  assert.deepEqual(c.args.slice(8, 13), ["--", "bash", "-lc", 'exec "$@"', "_"]);
  assert.equal(c.args[13], "claude");
  assert.equal(c.stdin, "PROMPT");
  const x = buildCommand(LLMS[1], "PROMPT", "/home/pc2/tide-tables", "pc2");
  assert.ok(!x.args.includes("-i") && x.args.includes("read-only") && x.args.at(-1) === "PROMPT");
});

test("a template can set its own per-message limit", async () => {
  const r = room({ replies_per_message: 1 }), f = fakeDeps(IDEAS);
  await roomTool(r, "give_turn", { participant: "claude", ask: "a" }, f.deps);
  assert.ok((await roomTool(r, "give_turn", { participant: "codex", ask: "b" }, f.deps)).error);
});

test("the reply cap ends the meeting: no more turns after it", async () => {
  const r = room({ max_replies: 3 }), f = fakeDeps(IDEAS);
  record(r.meeting, "grok", "Welcome.");
  await roomTool(r, "give_turn", { participant: "claude", ask: "a" }, f.deps);
  assert.equal(r.capHit, null);
  await roomTool(r, "give_turn", { participant: "codex", ask: "b" }, f.deps);
  assert.equal(r.capHit, "3-reply cap");
  assert.match((await roomTool(r, "give_turn", { participant: "claude", ask: "c" }, f.deps)).error, /3-reply cap/);
  assert.equal(f.asked.length, 2);
});

test("a reply that repeats a recent one is dropped", async () => {
  const r = room(), f = fakeDeps(["Pin the needs-you column so it never scrolls away.", "I agree: pin the needs you column, so it never scrolls away!"]);
  await roomTool(r, "give_turn", { participant: "claude", ask: "a" }, f.deps);
  const out = await roomTool(r, "give_turn", { participant: "codex", ask: "b" }, f.deps);
  assert.equal(out.dropped, true);
  assert.equal(r.meeting.entries.filter((e) => e.kind === "say").length, 1);
  assert.equal(r.sinceYou, 1, "a dropped reply doesn't use up a turn");
});

test("similarity", () => {
  assert.ok(similarity("Pin the needs-you column at the top", "pin the needs you column at the top.") > 0.9);
  assert.ok(similarity("Pin the needs-you column at the top", "Group agents by repo with headers") < 0.3);
  assert.equal(similarity("", "x"), 0);
});

test("a participant that fails is reported, not crashed on", async () => {
  const r = room(), f = fakeDeps([{ text: "", usage: { input: 0, output: 0, cached: 0 }, api_cost: null, error: "The 'gpt-6.2-sol' model is not supported" }]);
  const out = await roomTool(r, "give_turn", { participant: "codex", ask: "a" }, f.deps);
  assert.match(out.error, /Codex couldn't answer: The 'gpt-6.2-sol' model/);
  assert.match(r.meeting.entries.at(-1).text, /couldn't answer/);
  assert.equal(r.sinceYou, 0);
});

test("participants' cost: Claude at its reported API rate, $0 billed; nothing billed adds to the cost cap", async () => {
  const r = room(), f = fakeDeps(IDEAS);
  await roomTool(r, "give_turn", { participant: "claude", ask: "a" }, f.deps);
  await roomTool(r, "give_turn", { participant: "claude", ask: "b" }, f.deps);
  await roomTool(r, "give_turn", { participant: "codex", ask: "c" }, f.deps);
  const p = r.meeting.participants;
  assert.deepEqual([p.claude.turns, p.claude.input, p.claude.billed], [2, 2000, false]);
  assert.ok(Math.abs(p.claude.api_cost - 0.04) < 1e-12);
  assert.equal(totals(r.meeting).billed, 0);
  const md = costMd(r.meeting);
  assert.match(md, /\| Claude \(CLI\) \| 2 \| 2k \/ 100 \| — \| \$0\.040 at API rates · \$0 on your plan \|/);
  assert.match(md, /\| Codex \(CLI\) \| 1 \| 1k \/ 50 \| — \| unknown at API rates · \$0 on your plan \|/);
});

test("agenda items are ticked off and counted in cost.md", async () => {
  const r = room();
  assert.deepEqual(await roomTool(r, "agenda_done", { item: "goal" }, {}), { done: ["Goal"], next: "Ideas" });
  assert.ok((await roomTool(r, "agenda_done", { item: "Lunch" }, {})).error);
  assert.match(costMd(r.meeting), /Agenda: 1 of 3 done/);
});

test("Grok reads files only inside the meeting's repos, on the machine they're on", async () => {
  const r = room(), f = fakeDeps(IDEAS);
  const ok = await roomTool(r, "read_file", { repo: "tide-tables", path: "src/a.ts" }, f.deps);
  assert.equal(ok.path, "/home/pc2/tide-tables/src/a.ts");
  assert.deepEqual(f.hcCalls[0], ["file", "read", "--on", "pc2", "--offset", "1", "--limit", "400", "/home/pc2/tide-tables/src/a.ts"]);
  await roomTool(r, "read_file", { repo: "herdr-mods", path: "README.md" }, f.deps);
  assert.deepEqual(f.hcCalls[1].slice(-1), ["/Users/me/herdr-mods/README.md"], "the Mac's copy when there is one");
  assert.ok(!f.hcCalls[1].includes("--on"));
  for (const bad of [{ repo: "tide-tables", path: "../../etc/passwd" }, { repo: "secret", path: "a" }]) assert.ok((await roomTool(r, "read_file", bad, f.deps)).error);
  assert.equal(f.hcCalls.length, 2);
});

test("in a meeting, a note to an agent still waits for Y, and only goes to agents in its repos", async () => {
  const r = room();
  const no = fakeDeps(IDEAS);
  assert.equal((await roomTool(r, "send_to_agent", { agent: "pc2/t1c", note: "rebase" }, no.deps)).sent, false);
  assert.deepEqual(no.hcCalls, []);
  let who = null;
  const yes = fakeDeps(IDEAS, { confirm: async (_n, w) => { who = w; return true; } });
  assert.deepEqual(await roomTool(r, "send_to_agent", { agent: "pc2/t1c", note: "rebase" }, yes.deps), { sent: true });
  assert.equal(who, "Claude Code (tide-tables / 1)");
  assert.deepEqual(yes.hcCalls, [["send", "pc2/t1c", "rebase"]]);
  assert.ok((await roomTool(r, "send_to_agent", { agent: "t99", note: "x" }, yes.deps)).error);
  assert.equal(yes.hcCalls.length, 1);
});

test("the tools Grok gets depend on the room", () => {
  assert.deepEqual(room().tools.map((t) => t.name), ["give_turn", "agenda_done", "read_file", "read_session", "send_to_agent"]);
  const meeting = createMeeting({ mode: "voice", agenda: ["Goal"] });
  assert.deepEqual(templateRoom({ template: { ...TEMPLATE, name: "1:1" }, meeting, home: "/h" }).tools.map((t) => t.name), ["agenda_done"]);
});

test("the participant's prompt has the transcript, with who said what", () => {
  const r = room();
  record(r.meeting, "you", "Should the board scroll per column?");
  record(r.meeting, "grok", "Grok is reading", { kind: "note" });
  const p = participantPrompt(r, LLMS[1], "what do you think?");
  assert.match(p, /You are Codex/);
  assert.match(p, /Others in the chat: Grok, Claude/);
  assert.match(p, /Developer: Should the board scroll per column\?/);
  assert.doesNotMatch(p, /Grok is reading/);
});

test("agentsIn finds agents working inside the picked repos, on the right machine", () => {
  const terms = [
    { address: "pc2/t1c", cwd: "/home/pc2/tide-tables/src", status: "working", agent: "claude-code", where: "tide-tables / 1" },
    { address: "t1f", cwd: "/home/pc2/tide-tables", status: "idle", agent: "codex", where: "x" },
    { address: "t2", cwd: "/Users/me/herdr-mods", status: null },
  ];
  assert.deepEqual(agentsIn(REPOS, terms).map((a) => [a.address, a.repo, a.program]), [["pc2/t1c", "tide-tables", "Claude Code"]]);
});

test("Claude's command is read-only with the model and effort; its JSON gives the answer and cost", () => {
  const c = buildCommand(LLMS[0], "PROMPT", "/w");
  assert.equal(c.cmd, "claude");
  assert.equal(c.stdin, "PROMPT");
  assert.deepEqual(c.args, ["-p", "--output-format", "json", "--model", "claude-sonnet-5-5", "--effort", "medium", "--tools", "Read,Grep,Glob", "--no-session-persistence", "--strict-mcp-config", "--disable-slash-commands"]);
  // The shape `claude -p --output-format json` printed on this Mac.
  const out = parseOutput(LLMS[0], JSON.stringify({ result: "OK", is_error: false, total_cost_usd: 0.0112143, usage: { input_tokens: 2, cache_creation_input_tokens: 2712, cache_read_input_tokens: 3223, output_tokens: 4 } }));
  assert.deepEqual(out, { text: "OK", usage: { input: 5937, output: 4, cached: 3223 }, api_cost: 0.0112143, error: null });
});

test("Codex's command is read-only with the model and effort; its events give the answer and tokens", () => {
  const llm = { ...LLMS[1], prices: { input_per_million: 2, cached_input_per_million: 0.1, output_per_million: 10 } };
  const c = buildCommand(llm, "PROMPT", "/w");
  assert.deepEqual(c.args, ["exec", "--json", "-m", "gpt-6.2-sol", "-c", 'model_reasoning_effort="medium"', "-s", "read-only", "--skip-git-repo-check", "--ephemeral", "-C", "/w", "PROMPT"]);
  // The events `codex exec --json` printed on this Mac.
  const ok = [
    '{"type":"thread.started","thread_id":"x"}', '{"type":"turn.started"}',
    '{"type":"item.completed","item":{"id":"item_0","type":"agent_message","text":"OK"}}',
    '{"type":"turn.completed","usage":{"input_tokens":16253,"cached_input_tokens":13184,"cache_write_input_tokens":0,"output_tokens":5,"reasoning_output_tokens":0}}',
  ].join("\n");
  const out = parseOutput(llm, ok);
  assert.equal(out.text, "OK");
  assert.deepEqual(out.usage, { input: 16253, output: 5, cached: 13184 });
  assert.ok(Math.abs(out.api_cost - (3069 * 2 + 13184 * 0.1 + 5 * 10) / 1e6) < 1e-12);
  const failed = '{"type":"turn.failed","error":{"message":"{\\"type\\":\\"error\\",\\"status\\":400,\\"error\\":{\\"message\\":\\"The \'gpt-6.2-sol\' model is not supported when using Codex with a ChatGPT account.\\"}}"}}';
  assert.match(parseOutput(llm, failed).error, /not supported when using Codex with a ChatGPT account/);
});

test("other CLIs use the args from settings", async () => {
  const gemini = { id: "gemini", name: "Gemini", kind: "generic", command: "gemini", model: "g3", args: ["-p", "{prompt}", "-m", "{model}", "--output-format", "json"] };
  assert.deepEqual(buildCommand(gemini, "HI", "/w"), { cmd: "gemini", args: ["-p", "HI", "-m", "g3", "--output-format", "json"], stdin: null });
  assert.equal(parseOutput(gemini, '{"response":" hey ","stats":{}}').text, "hey");
  assert.equal(parseOutput(gemini, "plain words\n").text, "plain words");
  const out = await askLlm(gemini, "HI", { cwd: "/w", run: async () => ({ code: 1, stdout: "", stderr: "boom\nauth needed" }) });
  assert.equal(out.error, "boom auth needed");
});

test("the write-up fills the template's files from Grok's JSON, and is costed on its own line", async () => {
  const m = createMeeting({ template: "1:1", mode: "voice", startedAt: 0, prices: { chat_input_per_million: 1.25, chat_output_per_million: 2.5 } });
  record(m, "you", "Let's pin the column.", { at: 1000 });
  m.endedAt = 60000;
  const formats = { "summary.md": "# 1:1 · <topic>", "action-items.md": "# Action items" };
  assert.match(writeUpPrompt(m, formats), /<format file="summary.md">\n# 1:1 · <topic>\n<\/format>/);
  const chat = { start() {}, send: async () => ({ text: '```json\n{"files":{"summary.md":"# 1:1 · Board","action-items.md":"# Action items\\n- [ ] Pin it","extra.md":"no"}}\n```', usage: { input: 4000, output: 400, cached: 0 } }) };
  const files = await writeUp({ chat, meeting: m, formats });
  assert.deepEqual(Object.keys(files), ["summary.md", "action-items.md"]);
  assert.equal(m.participants["grok-write-up"].label, "Grok (write-up)");
  assert.ok(Math.abs(m.participants["grok-write-up"].cost - (4000 * 1.25 + 400 * 2.5) / 1e6) < 1e-12);
  assert.throws(() => parseWriteUp('{"files":{}}', formats), /none of the files/);
  const slow = { start() {}, send: () => new Promise(() => {}) };
  await assert.rejects(writeUp({ chat: slow, meeting: m, formats, timeout: 20 }), /too long/);
});

test("a reply that ends by asking one participant names who should get the turn", async () => {
  const { addressedTo } = await import("../mods/call/voice/room.js");
  const r = room();
  assert.equal(addressedTo(r, "For ideas, a thin proxy. Claude, what would you add or change about that shape?"), "claude");
  assert.equal(addressedTo(r, "Codex laid out three paths. Claude, do you agree?"), "claude");
  assert.equal(addressedTo(r, "Which do you prefer, Claude or Codex?"), null);
  assert.equal(addressedTo(r, "Handing to Codex."), null);
  assert.equal(addressedTo(r, "What should we do?"), null);
});

test("participants are told to be quick, short and to use bullet points", () => {
  const p = participantPrompt(room(), LLMS[0], "Ideas?");
  assert.match(p, /at most three/);
  assert.match(p, /about 80 words/);
  assert.match(p, /bullet points/);
});
