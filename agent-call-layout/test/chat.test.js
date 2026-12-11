import { test } from "node:test";
import assert from "node:assert/strict";
import { createChat, normalizeUsage } from "../mods/call/voice/providers/grok.js";
import { loadChat, CHATS } from "../mods/call/voice/providers/index.js";
import { chatTurn, feedLine } from "../mods/call/voice/chat.js";
import { createMeeting, totals } from "../mods/call/voice/meeting.js";
import { TOOLS, instructions } from "../mods/call/voice/harness.js";
import { agentRoom } from "../mods/call/voice/room.js";

const target = { address: "pc2/t1c", machine: "pc2", cwd: "/home/pc2/tide-tables", program: "Claude Code", where: "tide-tables / 1" };
const PRICES = { chat_input_per_million: 1.25, chat_cached_input_per_million: 0.2, chat_output_per_million: 2.5 };

// A fake xAI Responses endpoint: replies in order, records each request body.
function fakeFetch(replies) {
  const bodies = [];
  const fetchImpl = async (url, init) => {
    bodies.push({ url, headers: init.headers, body: JSON.parse(init.body) });
    const r = replies.shift();
    return { ok: r.status ? r.status < 400 : true, status: r.status ?? 200, text: async () => (typeof r.json === "string" ? r.json : JSON.stringify(r.json)) };
  };
  return { fetchImpl, bodies };
}
const text = (id, t, usage = { input_tokens: 100, output_tokens: 10 }) => ({ json: { id, output: [{ type: "message", role: "assistant", content: [{ type: "output_text", text: t }] }], usage } });
const call = (id, name, args, usage = { input_tokens: 100, output_tokens: 10 }) => ({ json: { id, output: [{ type: "function_call", call_id: `c-${id}`, name, arguments: JSON.stringify(args) }], usage } });

// A fake hc that records what would have left the meeting.
const fakeHc = (calls) => async (args) => { calls.push(args); return { code: 0, stdout: args[0] === "read" ? "SCREEN" : "", stderr: "" }; };

test("chat posts to xAI's Responses API with the key, the model and the tools", async () => {
  const { fetchImpl, bodies } = fakeFetch([text("r1", "Hello.")]);
  const chat = createChat({ apiKey: "KEY", config: { chat_model: "grok-4.3" }, fetchImpl });
  chat.start({ instructions: "BRIEF", tools: TOOLS });
  const out = await chat.send("hi");
  assert.equal(out.text, "Hello.");
  assert.equal(bodies[0].url, "https://api.x.ai/v1/responses");
  assert.equal(bodies[0].headers.Authorization, "Bearer KEY");
  assert.equal(bodies[0].body.model, "grok-4.3");
  assert.deepEqual(bodies[0].body.input, [{ role: "system", content: "BRIEF" }, { role: "user", content: "hi" }]);
  assert.deepEqual(bodies[0].body.tools.map((t) => [t.type, t.name]), [["function", "read_session"], ["function", "read_file"], ["function", "send_to_agent"]]);
  assert.equal(bodies[0].body.previous_response_id, undefined);
});

test("chat runs tool calls and answers them by call_id, continuing the same response chain", async () => {
  const { fetchImpl, bodies } = fakeFetch([call("r1", "read_file", { path: "a.ts" }), text("r2", "It's fine."), text("r3", "Sure.")]);
  const chat = createChat({ apiKey: "K", fetchImpl });
  chat.start({ instructions: "B", tools: TOOLS });
  const seen = [];
  const out = await chat.send("look at a.ts", { runTool: async (name, args) => { seen.push([name, args]); return { text: "x" }; } });
  assert.deepEqual(seen, [["read_file", { path: "a.ts" }]]);
  assert.equal(out.text, "It's fine.");
  assert.deepEqual(bodies[1].body.input, [{ type: "function_call_output", call_id: "c-r1", output: "{\"text\":\"x\"}" }]);
  assert.equal(bodies[1].body.previous_response_id, "r1");
  assert.deepEqual(out.usage, { input: 200, output: 20, cached: 0, requests: 2, reported_usd: null });
  await chat.send("thanks");
  assert.deepEqual(bodies[2].body.input, [{ role: "user", content: "thanks" }]);
  assert.equal(bodies[2].body.previous_response_id, "r2");
});

test("a chat can't loop on tool calls forever", async () => {
  const { fetchImpl, bodies } = fakeFetch(Array.from({ length: 20 }, (_, i) => call(`r${i}`, "read_session", {})));
  const chat = createChat({ apiKey: "K", fetchImpl });
  chat.start({ instructions: "B", tools: TOOLS });
  const out = await chat.send("go", { runTool: async () => ({}) });
  assert.equal(bodies.length, 9);
  assert.match(out.text, /too many tool calls/);
});

test("an API error is reported, not swallowed", async () => {
  const { fetchImpl } = fakeFetch([{ status: 401, json: { error: { message: "bad key" } } }]);
  const chat = createChat({ apiKey: "K", fetchImpl });
  chat.start({ instructions: "B", tools: [] });
  await assert.rejects(chat.send("hi"), /xAI 401: bad key/);
});

test("usage in either of xAI's shapes", () => {
  assert.deepEqual(normalizeUsage({ input_tokens: 5, output_tokens: 2, input_tokens_details: { cached_tokens: 3 }, cost_in_usd_ticks: 1e8 }), { input: 5, output: 2, cached: 3, reported_usd: 0.01 });
  assert.deepEqual(normalizeUsage({ prompt_tokens: 5, completion_tokens: 2, prompt_tokens_details: { cached_tokens: 1 } }), { input: 5, output: 2, cached: 1, reported_usd: null });
  assert.deepEqual(normalizeUsage(undefined), { input: 0, output: 0, cached: 0, reported_usd: null });
});

test("chat providers are swappable by name", () => {
  assert.equal(loadChat("grok"), CHATS.grok);
  assert.throws(() => loadChat("nope"), /No chat provider called "nope"/);
});

// A fake chat provider that asks for one tool, then answers.
function scriptedChat(tool) {
  return {
    model: "fake",
    async send(_text, { runTool, onToolCall }) {
      let result = null;
      if (tool) { onToolCall({ id: "1", name: tool.name, args: tool.args }); result = await runTool(tool.name, tool.args); }
      return { text: `done ${JSON.stringify(result)}`, usage: { input: 1000, output: 100, cached: 0, requests: tool ? 2 : 1 } };
    },
  };
}
const chatMeeting = () => createMeeting({ mode: "chat", prices: PRICES });

test("in a chat, a note goes to the agent only after Y", async () => {
  const calls = [];
  const m = chatMeeting();
  const r = await chatTurn({ chat: scriptedChat({ name: "send_to_agent", args: { note: "Run the tests" } }), meeting: m, text: "tell it to run the tests", room: agentRoom(target), deps: { hc: fakeHc(calls), confirm: async () => true } });
  assert.deepEqual(calls, [["send", "pc2/t1c", "Run the tests"]]);
  assert.match(r.text, /"sent":true/);
});

test("in a chat, N (or no answer) sends nothing", async () => {
  const calls = [];
  let asked = null;
  await chatTurn({ chat: scriptedChat({ name: "send_to_agent", args: { note: "Run the tests" } }), meeting: chatMeeting(), text: "x", room: agentRoom(target), deps: { hc: fakeHc(calls), confirm: async (note, who) => { asked = [note, who]; return false; } } });
  assert.deepEqual(asked, ["Run the tests", "Claude Code (tide-tables / 1)"]);
  assert.deepEqual(calls, []);
});

test("in a chat, read_file still can't leave the agent's folder", async () => {
  const calls = [];
  const r = await chatTurn({ chat: scriptedChat({ name: "read_file", args: { path: "../../etc/passwd" } }), meeting: chatMeeting(), text: "x", room: agentRoom(target), deps: { hc: fakeHc(calls) } });
  assert.deepEqual(calls, []);
  assert.match(r.text, /Only files inside/);
});

test("a chat turn is recorded: your message, Grok's tool use, its answer and the cost", async () => {
  const m = chatMeeting();
  await chatTurn({ chat: scriptedChat({ name: "read_session", args: {} }), meeting: m, text: "what's it doing?", room: agentRoom(target), deps: { hc: fakeHc([]) } });
  assert.deepEqual(m.entries.map((e) => [e.who, e.kind, e.text.slice(0, 20)]), [
    ["you", "say", "what's it doing?"],
    ["grok", "note", "Grok is reading Clau"],
    ["grok", "say", "done {\"screen\":\"SCRE"],
  ]);
  assert.equal(m.participants.grok.turns, 1);
  assert.equal(m.participants.grok.input, 1000);
  assert.ok(Math.abs(totals(m).billed - (1000 * 1.25 + 100 * 2.5) / 1e6) < 1e-12);
});

test("the opening greeting isn't recorded as something you said", async () => {
  const m = chatMeeting();
  await chatTurn({ chat: scriptedChat(null), meeting: m, text: "Greet me", room: agentRoom(target), deps: { hc: fakeHc([]) }, greeting: true });
  assert.deepEqual(m.entries.map((e) => e.who), ["grok"]);
});

test("the chat briefing is written for typing, the call briefing for speaking", () => {
  assert.match(instructions(target, "S", "chat"), /text chat/);
  assert.doesNotMatch(instructions(target, "S", "chat"), /spoken/);
  assert.match(instructions(target, "S"), /voice call/);
});

test("the chat's line editor", () => {
  assert.deepEqual(feedLine("", "hello"), { buf: "hello", events: [] });
  assert.deepEqual(feedLine("hello", "\x7f\x7f\r"), { buf: "", events: [{ type: "line", text: "hel" }] });
  assert.deepEqual(feedLine("", "a\x1b[Ab\r"), { buf: "", events: [{ type: "line", text: "ab" }] });
  assert.deepEqual(feedLine("", "   \r"), { buf: "", events: [] });
  assert.deepEqual(feedLine("x", "\x03"), { buf: "x", events: [{ type: "leave" }] });
  assert.deepEqual(feedLine("abc", "\x15d"), { buf: "d", events: [] });
  assert.deepEqual(feedLine("", "one\rtwo\r"), { buf: "", events: [{ type: "line", text: "one" }, { type: "line", text: "two" }] });
  assert.deepEqual(feedLine("é", "\x7f"), { buf: "", events: [] });
});
