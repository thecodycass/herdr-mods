import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createMeeting, record, addGrokUsage, grokCost, totals, capCheck, end, transcriptMd, costMd, meetingJson, costRows, writeMeeting, folderName, CSV_HEADER, kTokens, dollars, mmss } from "../mods/call/voice/meeting.js";

const config = JSON.parse(fs.readFileSync(new URL("../mods/call/voice/config.json", import.meta.url), "utf8"));
const PRICES = { voice_per_minute: 0.08, voice_per_text_input: 0.004, chat_input_per_million: 1.25, chat_cached_input_per_million: 0.2, chat_output_per_million: 2.5 };
const START = new Date(2026, 11, 7, 14, 5, 0).getTime();   // local time, as the files use
const ABOUT = { program: "Claude Code", address: "pc2/t1c", machine: "pc2", cwd: "/home/pc2/tide-tables", where: "tide-tables / 1" };
const meeting = (mode, extra = {}) => createMeeting({ mode, about: ABOUT, startedAt: START, prices: PRICES, model: mode === "chat" ? "grok-4.3" : "grok-voice-latest", ...extra });

test("Grok's prices are in config.json, where they can be edited", () => {
  const p = config.grok.prices;
  for (const k of Object.keys(PRICES)) assert.equal(typeof p[k], "number", k);
  assert.match(p.source, /pricing/);
  assert.equal(config.meetings.max_minutes, 20);
  assert.equal(config.meetings.warn_minutes, 18);
});

test("chat cost is tokens at the per-million prices, with cached input cheaper", () => {
  assert.equal(grokCost(PRICES, { mode: "chat", input: 1_000_000, output: 0 }), 1.25);
  assert.equal(grokCost(PRICES, { mode: "chat", input: 0, output: 1_000_000 }), 2.5);
  assert.ok(Math.abs(grokCost(PRICES, { mode: "chat", input: 1_000_000, cached: 500_000, output: 0 }) - (0.625 + 0.1)) < 1e-12);
});

test("voice cost is minutes connected plus typed inputs, not tokens", () => {
  assert.ok(Math.abs(grokCost(PRICES, { mode: "voice", audio_min: 7.5, text_inputs: 2, input: 9e6, output: 9e6 }) - (0.6 + 0.008)) < 1e-12);
});

test("usage adds up over a meeting, and the total is the sum of the participants", () => {
  const m = meeting("chat");
  addGrokUsage(m, { turns: 1, input: 3000, output: 200, cached: 0 });
  addGrokUsage(m, { turns: 1, input: 5000, output: 300, cached: 2000 });
  const g = m.participants.grok;
  assert.deepEqual([g.turns, g.input, g.output, g.cached], [2, 8000, 500, 2000]);
  const expect = (6000 * 1.25 + 2000 * 0.2 + 500 * 2.5) / 1e6;
  assert.ok(Math.abs(g.cost - expect) < 1e-12);
  const t = totals(m);
  assert.equal(t.turns, 2);
  assert.equal(t.billed, g.cost);
  assert.equal(t.api, g.cost);
});

test("a voice meeting's cost counts minutes and the greeting", () => {
  const m = meeting("voice");
  addGrokUsage(m, { text_inputs: 1 });
  addGrokUsage(m, { turns: 3, input: 41000, output: 6000 });
  addGrokUsage(m, { audio_min: 7.5 });
  assert.ok(Math.abs(m.participants.grok.cost - 0.604) < 1e-12);
  assert.equal(m.participants.grok.label, "Grok (voice)");
});

test("the 20-minute cap: nothing before 18, a warning from 18, the end at 20", () => {
  const m = meeting("chat");
  assert.equal(capCheck(m, START + 17.99 * 60000), null);
  assert.equal(capCheck(m, START + 18 * 60000), "warn");
  assert.equal(capCheck(m, START + 19.99 * 60000), "warn");
  assert.equal(capCheck(m, START + 20 * 60000), "end");
  assert.equal(capCheck(meeting("chat", { caps: { warn_minutes: 1, max_minutes: 2 } }), START + 61000), "warn");
});

test("ending keeps the first reason", () => {
  const m = meeting("chat");
  end(m, "20-minute cap", START + 1200000);
  end(m, "you", START + 1300000);
  assert.equal(m.endedBy, "20-minute cap");
  assert.equal(m.endedAt, START + 1200000);
});

function sample() {
  const m = meeting("voice");
  record(m, "grok", "Hi. Claude is fixing the login test.", { at: START + 4000, spoken: true });
  record(m, "you", "Should it scroll per column?", { at: START + 12000 });
  record(m, "grok", "Grok is reading Claude Code's session", { at: START + 13000, kind: "note" });
  record(m, "grok", "Per column.\nOne long list hides things.", { at: START + 15000, spoken: true });
  record(m, "you", "   ", { at: START + 16000 });   // nothing said: not recorded
  addGrokUsage(m, { turns: 2, input: 41000, output: 6000, text_inputs: 1 });
  addGrokUsage(m, { audio_min: 3.25 });
  end(m, "you", START + 192000);
  return m;
}

test("transcript.md: who said what, when, with 🔊 for what Grok said aloud", () => {
  assert.equal(transcriptMd(sample()), [
    "# Transcript · 1:1 · 2026-12-07 · 03:12",
    "",
    "**About:** Claude Code (pc2 / pc2/t1c) · **Mode:** voice · **Started:** 14:05",
    "",
    "- **00:04 Grok 🔊:** Hi. Claude is fixing the login test.",
    "- **00:12 You:** Should it scroll per column?",
    "- *00:13 · Grok is reading Claude Code's session*",
    "- **00:15 Grok 🔊:** Per column.",
    "  One long list hides things.",
    "",
  ].join("\n"));
});

test("cost.md in the design's format", () => {
  assert.equal(costMd(sample()), [
    "# Cost · 1:1 · 2026-12-07 · 03:12",
    "",
    "| Participant | Turns | Tokens in / out | Audio min | Cost |",
    "|---|---|---|---|---|",
    "| Grok (voice) | 2 | 41k / 6.0k | 3.3 | $0.26 |",
    "| **Total** | 2 | | | **$0.26 billed · $0.26 at API rates** |",
    "",
    "Agenda: none · Action items: 0 · Ended by: you",
    "",
  ].join("\n").replace("6.0k", "6k"));
});

test("CLI participants show API rates and $0 billed", () => {
  const m = sample();
  m.participants.claude = { label: "Claude (CLI)", turns: 5, input: 88000, output: 3000, cached: 0, audio_min: 0, text_inputs: 0, cost: 0.31, api_cost: 0.31, billed: false };
  const md = costMd(m);
  assert.match(md, /\| Claude \(CLI\) \| 5 \| 88k \/ 3k \| — \| \$0\.31 at API rates · \$0 on your plan \|/);
  assert.match(md, /\| \*\*Total\*\* \| 7 \| \| \| \*\*\$0\.26 billed · \$0\.57 at API rates\*\* \|/);
});

test("meeting.json has the template, participants, caps and prices for tuning", () => {
  const j = JSON.parse(meetingJson(sample(), "/x"));
  assert.equal(j.template, "1:1");
  assert.equal(j.mode, "voice");
  assert.equal(j.length_s, 192);
  assert.equal(j.ended_by, "you");
  assert.deepEqual(j.caps, { warn_minutes: 18, max_minutes: 20, cost_cap: null, max_replies: null, replies_per_message: null });
  assert.equal(j.prices.voice_per_minute, 0.08);
  assert.deepEqual(j.participants.map((p) => p.name), ["You", "Grok"]);
  assert.equal(j.participants[1].model, "grok-voice-latest");
  assert.equal(j.about.address, "pc2/t1c");
  assert.equal(j.turns, 2);
});

test("costs.csv rows: one per participant, quoted where needed", () => {
  const rows = costRows(sample(), "2026-12-07 14-05 1-1");
  assert.deepEqual(rows, ["2026-12-07,14:05,1:1,voice,Grok (voice),2,41000,6000,3.25,0.264000,0.264000,yes,192,you,2026-12-07 14-05 1-1"]);
  const m = sample(); m.template = 'a, "b"';
  assert.match(costRows(m)[0], /^2026-12-07,14:05,"a, ""b""",/);
  assert.equal(CSV_HEADER.split(",").length, rows[0].split(",").length);
});

test("files go to <date> <time> <template>/, costs.csv gets its header once, and a second meeting gets its own folder", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "meetings-"));
  try {
    assert.equal(folderName(sample()), "2026-12-07 14-05 1-1");
    const a = writeMeeting(sample(), { root });
    const b = writeMeeting(sample(), { root });
    assert.equal(path.basename(a), "2026-12-07 14-05 1-1");
    assert.equal(path.basename(b), "2026-12-07 14-05 1-1 (2)");
    for (const f of ["transcript.md", "cost.md", "meeting.json"]) assert.ok(fs.existsSync(path.join(a, f)), f);
    const csv = fs.readFileSync(path.join(root, "costs.csv"), "utf8").trim().split("\n");
    assert.equal(csv[0], CSV_HEADER);
    assert.equal(csv.length, 3);
    assert.ok(csv[2].endsWith(",2026-12-07 14-05 1-1 (2)"));
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test("formatting helpers", () => {
  assert.deepEqual([kTokens(950), kTokens(1500), kTokens(41000), kTokens(6000)], ["950", "1.5k", "41k", "6k"]);
  assert.deepEqual([dollars(0), dollars(0.0042), dollars(0.41), dollars(1.234)], ["$0.00", "$0.004", "$0.41", "$1.23"]);
  assert.equal(mmss(1200000), "20:00");
});
