import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { addReaction, newReactions, reactionsFile, reactionTarget } from "../mods/call/voice/reactions.js";
import { createMeeting, record, participant } from "../mods/call/voice/meeting.js";

test("reactions are passed in a file per meeting terminal, and read once each", () => {
  const env = { HERDR_APP_HOME: fs.mkdtempSync(path.join(os.tmpdir(), "react-")) };
  const file = reactionsFile("t5", env);
  assert.equal(file, path.join(env.HERDR_APP_HOME, "data", "call", "reactions", "t5.jsonl"));
  assert.deepEqual(newReactions(file, 0), { reactions: [], offset: 0 }, "no file yet");
  addReaction("t5", "👍", { env, at: 1 });
  addReaction("t5", "🤯", { env, at: 2 });
  let r = newReactions(file, 0);
  assert.deepEqual(r.reactions, [{ emoji: "👍", at: 1 }, { emoji: "🤯", at: 2 }]);
  assert.deepEqual(newReactions(file, r.offset).reactions, [], "nothing new");
  fs.appendFileSync(file, '{"emoji":"👏","at":3}\n{"emoji":"🎉"');   // the last line is still being written
  r = newReactions(file, r.offset);
  assert.deepEqual(r.reactions, [{ emoji: "👏", at: 3 }]);
  fs.appendFileSync(file, ',"at":4}\n');
  assert.deepEqual(newReactions(file, r.offset).reactions, [{ emoji: "🎉", at: 4 }]);
  assert.throws(() => addReaction("t5", "rm -rf", { env }));
  assert.equal(path.basename(reactionsFile("pc2/t9", env)), "pc2_t9.jsonl");
});

test("a reaction is for whoever spoke last, other than you", () => {
  const m = createMeeting({ mode: "chat", agenda: ["Goal"] });
  assert.equal(reactionTarget(m), null);
  participant(m, "claude", "Claude (CLI)", false);
  record(m, "grok", "Claude, ideas?");
  record(m, "claude", "Register it in the MCP gateway.");
  record(m, "grok", "Grok is giving Codex a turn", { kind: "note" });
  record(m, "you", "Nice.");
  assert.deepEqual(reactionTarget(m), { who: "claude", name: "Claude", text: "Register it in the MCP gateway." });
});
