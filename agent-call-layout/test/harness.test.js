import { test } from "node:test";
import assert from "node:assert/strict";
import { runTool, insideFolder, micOpen, pcmMs, split, instructions, TOOLS, createHearing, sameUtterance } from "../mods/call/voice/harness.js";

const target = { address: "pc2/t1c", machine: "pc2", cwd: "/home/pc2/tide-tables", program: "Claude Code", where: "tide-tables / 1" };
const fakeHc = (calls, reply = { code: 0, stdout: "ok", stderr: "" }) => async (args) => { calls.push(args); return reply; };

test("a hand-off is sent only after the person says yes", async () => {
  const calls = [];
  const out = await runTool("send_to_agent", { note: "Run the tests first" }, target, { hc: fakeHc(calls), confirm: async () => true });
  assert.deepEqual(out, { sent: true });
  assert.deepEqual(calls, [["send", "pc2/t1c", "Run the tests first"]]);
});

test("a declined hand-off sends nothing", async () => {
  const calls = [];
  const out = await runTool("send_to_agent", { note: "Run the tests first" }, target, { hc: fakeHc(calls), confirm: async () => false });
  assert.equal(out.sent, false);
  assert.deepEqual(calls, []);
});

test("an empty hand-off never asks or sends", async () => {
  const calls = []; let asked = false;
  const out = await runTool("send_to_agent", { note: "  " }, target, { hc: fakeHc(calls), confirm: async () => { asked = true; return true; } });
  assert.ok(out.error);
  assert.equal(asked, false);
  assert.deepEqual(calls, []);
});

test("read_file stays inside the agent's folder", async () => {
  for (const bad of ["../secrets.txt", "/etc/passwd", "src/../../x", "", undefined]) {
    const calls = [];
    const out = await runTool("read_file", { path: bad }, target, { hc: fakeHc(calls) });
    assert.ok(out.error, `should refuse ${bad}`);
    assert.deepEqual(calls, []);
  }
});

test("read_file reads on the agent's machine, a limited number of lines", async () => {
  const calls = [];
  const out = await runTool("read_file", { path: "src/app.ts", offset: 20 }, target, { hc: fakeHc(calls) });
  assert.equal(out.path, "/home/pc2/tide-tables/src/app.ts");
  assert.deepEqual(calls[0], ["file", "read", "--on", "pc2", "--offset", "20", "--limit", "400", "/home/pc2/tide-tables/src/app.ts"]);
});

test("read_file on this computer has no --on", async () => {
  const calls = [];
  await runTool("read_file", { path: "a.md" }, { ...target, address: "t11", machine: null }, { hc: fakeHc(calls) });
  assert.ok(!calls[0].includes("--on"));
});

test("read_session reads the agent's terminal", async () => {
  const calls = [];
  const out = await runTool("read_session", {}, target, { hc: fakeHc(calls, { code: 0, stdout: "screen", stderr: "" }) });
  assert.deepEqual(calls, [["read", "pc2/t1c"]]);
  assert.equal(out.screen, "screen");
});

test("an unknown tool is an error, not a crash", async () => {
  assert.ok((await runTool("rm_rf", {}, target, { hc: fakeHc([]) })).error);
});

test("insideFolder", () => {
  assert.equal(insideFolder("/a/b", "c/d"), "/a/b/c/d");
  assert.equal(insideFolder("/a/b", "/a/b/c"), "/a/b/c");
  assert.equal(insideFolder("/a/b", "/a/bc"), null);
  assert.equal(insideFolder(null, "x"), null);
});

test("the mic is closed while muted, and while the call agent speaks unless in duplex", () => {
  assert.equal(micOpen({ muted: true, duplex: true, playingUntil: 0, now: 1000 }), false);
  assert.equal(micOpen({ muted: false, duplex: false, playingUntil: 1000, now: 1200 }), false);
  assert.equal(micOpen({ muted: false, duplex: false, playingUntil: 1000, now: 1500 }), true);
  assert.equal(micOpen({ muted: false, duplex: true, playingUntil: 5000, now: 1000 }), true);
});

test("helpers", () => {
  assert.equal(pcmMs(48000, 24000), 1000);
  assert.deepEqual(split("pc2/t1c"), { machine: "pc2", local: "t1c" });
  assert.deepEqual(split("t11"), { machine: null, local: "t11" });
  assert.ok(instructions(target, "SCREEN").includes("SCREEN"));
  assert.deepEqual(TOOLS.map((t) => t.name), ["read_session", "read_file", "send_to_agent"]);
});

// Fake timers, so the quiet gap can be stepped through.
function fakeTimers() {
  let next = 1; const live = new Map();
  return { set: (f) => { live.set(next, f); return next++; }, clear: (id) => live.delete(id), fire: () => { const fs = [...live.values()]; live.clear(); fs.forEach((f) => f()); } };
}

test("live speech-to-text that grows is shown and recorded once, as the full sentence", () => {
  const out = [], timers = fakeTimers();
  const h = createHearing((t) => out.push(t), { timers });
  for (const t of ["I want to", "I want to have a better way", "I want to have a better way of connecting GitHub, Tight Tables, and", "I want to have a better way of connecting GitHub, Tight Tables, and allowing the implement section.", "I want to have a better way of connecting GitHub, Tight Tables, and allowing the implement section."]) h.heard(t);
  assert.deepEqual(out, []);
  timers.fire();
  assert.deepEqual(out, ["I want to have a better way of connecting GitHub, Tight Tables, and allowing the implement section."]);
});

test("a new sentence, or Grok answering, finishes the one before", () => {
  const out = [], timers = fakeTimers();
  const h = createHearing((t) => out.push(t), { timers });
  h.heard("Let's start with GitHub.", "item1");
  h.heard("Then the sandbox.", "item2");
  assert.deepEqual(out, ["Let's start with GitHub."]);
  h.heard("Then the sandbox, with MCPs.", "item2");
  h.flush();
  assert.deepEqual(out, ["Let's start with GitHub.", "Then the sandbox, with MCPs."]);
  h.flush();
  assert.equal(out.length, 2);
});

test("the same item's corrected text replaces it, even when it isn't longer", () => {
  const out = [], timers = fakeTimers();
  const h = createHearing((t) => out.push(t), { timers });
  h.heard("connect tight tables", "i1");
  h.heard("connect tide-tables", "i1");
  timers.fire();
  assert.deepEqual(out, ["connect tide-tables"]);
  assert.ok(sameUtterance("I want", "i want, to", null, null));
  assert.ok(!sameUtterance("Hello there", "Goodbye", null, null));
});

test("a repeat that comes after the sentence was finished corrects it instead of adding a line", () => {
  const out = [], timers = fakeTimers();
  const h = createHearing((t) => { const e = { text: t }; out.push(e); return e; }, { timers, update: (e, t) => { e.text = t; } });
  h.heard("I want to brainstorm");
  timers.fire();
  h.heard("I want to brainstorm");
  h.heard("Tide Tables is a small app. I am trying to connect");
  h.flush();
  h.heard("Tide Tables is a small app. I am trying to connect something like LiteLLM");
  h.heard("Tide Tables is a small app. I am trying to connect something like LiteLLM");
  assert.deepEqual(out.map((e) => e.text), ["I want to brainstorm", "Tide Tables is a small app. I am trying to connect something like LiteLLM"]);
});
