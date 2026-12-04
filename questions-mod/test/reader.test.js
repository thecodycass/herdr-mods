import { test } from "node:test";
import assert from "node:assert/strict";
import { summarize } from "../mods/agent-questions/reader.js";

const agent = (...content) => ({ type: "assistant", message: { content } });
const says = text => agent({ type: "text", text });
const works = agent({ type: "tool_use", name: "Bash", input: {} });
const you = { type: "user", origin: { kind: "human" }, message: { content: "I rebased" } };
const finished = { type: "user", origin: { kind: "task-notification" }, message: { content: "Tests finished" } };
const open = (...entries) => summarize(entries.map(entry => JSON.stringify(entry)).join("\n")).questions.map(question => question.text);

test("a question is open until you reply", () => {
  assert.deepEqual(open(says("Done. May I push it?")), ["May I push it?"]);
  assert.deepEqual(open(says("Done. May I push it?"), you), []);
});

test("a question the agent carried on past stays, even after you write about something else", () => {
  assert.deepEqual(open(says("May I fix the gaps?"), finished, says("Tests pass."), you), ["May I fix the gaps?"]);
  assert.deepEqual(open(says("Tabs or spaces?"), works, you), ["Tabs or spaces?"]);
});

test("a question asked again is listed once", () => {
  assert.deepEqual(open(says("**May I push?**"), finished, says("Still waiting. May I push?")), ["May I push?"]);
});

test("question marks in code, quotes and links aren't questions", () => {
  assert.deepEqual(open(says('```\nwhat?\n```\n> why?\nIt asks "Are you sure?" first. See https://a.b/?c=d for more.')), []);
});

test("a question comes with the message it was in", () => {
  const { questions } = summarize(JSON.stringify(says("I found two more gaps.\n\nMay I fix those too?")));
  assert.equal(questions[0].message, "I found two more gaps.\n\nMay I fix those too?");
});

test("Codex's questions work the same way", () => {
  const item = (type, text) => ({ payload: { type: "item_completed", item: { type, content: [{ text }] } } });
  assert.deepEqual(open(item("AgentMessage", "Tabs or spaces?")), ["Tabs or spaces?"]);
  assert.deepEqual(open(item("AgentMessage", "Tabs or spaces?"), item("UserMessage", "Tabs")), []);
  assert.deepEqual(open(item("AgentMessage", "Tabs or spaces?"), item("CommandExecution"), item("UserMessage", "Hi")), ["Tabs or spaces?"]);
});
