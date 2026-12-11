import { test } from "node:test";
import assert from "node:assert/strict";
import createProvider from "../mods/call/voice/providers/grok.js";
import { load, PROVIDERS } from "../mods/call/voice/providers/index.js";

class FakeSocket {
  constructor(url, opts) { this.url = url; this.opts = opts; this.sent = []; this.readyState = 1; FakeSocket.last = this; setTimeout(() => this.onopen?.(), 0); }
  send(s) { this.sent.push(JSON.parse(s)); }
  close() {}
}

async function connected(on = {}) {
  const p = createProvider({ apiKey: "KEY", config: { voice: "eve" }, WebSocketImpl: FakeSocket });
  await p.connect({ instructions: "hi", tools: [{ name: "read_session", description: "d", parameters: { type: "object", properties: {} } }], on });
  return { p, ws: FakeSocket.last };
}

test("connects with the key and sets up the session", async () => {
  const { ws } = await connected();
  assert.match(ws.url, /^wss:\/\/api\.x\.ai\/v1\/realtime\?model=grok-voice-latest$/);
  assert.equal(ws.opts.headers.Authorization, "Bearer KEY");
  const s = ws.sent[0];
  assert.equal(s.type, "session.update");
  assert.equal(s.session.voice, "eve");
  assert.equal(s.session.turn_detection.type, "server_vad");
  assert.equal(s.session.audio.input.format.rate, 24000);
  assert.deepEqual(s.session.tools[0], { type: "function", name: "read_session", description: "d", parameters: { type: "object", properties: {} } });
});

test("turns server events into callbacks", async () => {
  const got = [];
  const { p } = await connected({
    audio: (b) => got.push(["audio", b.length]),
    transcript: (r, t) => got.push(["transcript", r, t]),
    toolCall: (c) => got.push(["tool", c]),
    replyDone: (d) => got.push(["done", d]),
    error: (m) => got.push(["error", m]),
  });
  p._handle({ type: "response.output_audio.delta", delta: Buffer.from([1, 2, 3, 4]).toString("base64") });
  p._handle({ type: "response.output_audio_transcript.done", transcript: " Hello " });
  p._handle({ type: "conversation.item.input_audio_transcription.completed", transcript: "hey" });
  p._handle({ type: "response.function_call_arguments.done", call_id: "c1", name: "read_file", arguments: "{\"path\":\"a\"}" });
  p._handle({ type: "response.function_call_arguments.done", call_id: "c2", name: "read_session", arguments: "not json" });
  p._handle({ type: "response.done" });
  p._handle({ type: "error", error: { message: "bad" } });
  assert.deepEqual(got, [
    ["audio", 4],
    ["transcript", "assistant", "Hello"],
    ["transcript", "user", "hey"],
    ["tool", { id: "c1", name: "read_file", args: { path: "a" } }],
    ["tool", { id: "c2", name: "read_session", args: {} }],
    ["done", { toolCalls: ["c1", "c2"] }],
    ["error", "bad"],
  ]);
});

test("sends audio, tool results and text in the API's shapes", async () => {
  const { p, ws } = await connected();
  ws.sent.length = 0;
  p.sendAudio(Buffer.from([0, 1]));
  p.sendToolResults([{ id: "c1", output: { ok: true } }, { id: "c2", output: { error: "x" } }]);
  p.sendText("hello");
  assert.deepEqual(ws.sent.map((e) => e.type), ["input_audio_buffer.append", "conversation.item.create", "conversation.item.create", "response.create", "conversation.item.create", "response.create"]);
  assert.equal(ws.sent[0].audio, Buffer.from([0, 1]).toString("base64"));
  assert.deepEqual(ws.sent[1].item, { type: "function_call_output", call_id: "c1", output: "{\"ok\":true}" });
});

test("providers are swappable by name", () => {
  assert.equal(load("grok"), PROVIDERS.grok);
  assert.throws(() => load("nope"), /No voice provider called "nope"/);
});

test("a call reports each reply's token usage, for the cost log", async () => {
  const got = [];
  const { p } = await connected({ usage: (u) => got.push(u), replyDone: () => got.push("done") });
  p._handle({ type: "response.done", response: { usage: { input_tokens: 40, output_tokens: 6, total_tokens: 46 } } });
  p._handle({ type: "response.done", response: {} });
  assert.deepEqual(got, [{ input: 40, output: 6, cached: 0, reported_usd: null }, "done", "done"]);
});
