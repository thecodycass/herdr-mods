import { test } from "node:test";
import assert from "node:assert/strict";
import { selectedText, selectionKey, tidy, titleFor, wanted } from "../mods/scratchpad/selection.js";

const at = (row, col) => ({ row, col });

test("no button without a selection", () => {
  assert.equal(selectionKey(null), null);
  assert.equal(selectionKey({ terminal: "t1", selection: null }), null);
  assert.equal(selectionKey({ terminal: "t1", selection: { start: at(3, 4), end: at(3, 4) } }), null);
});

test("a new selection gives a new key", () => {
  const one = selectionKey({ terminal: "t1", selection: { start: at(3, 4), end: at(9, 2) } });
  const two = selectionKey({ terminal: "t1", selection: { start: at(3, 4), end: at(9, 8) } });
  assert.ok(one && two && one !== two);
  assert.notEqual(one, selectionKey({ terminal: "t2", selection: { start: at(3, 4), end: at(9, 2) } }));
});

test("tidy drops the shared indent and blank ends", () => {
  assert.equal(tidy("\n  What to look at:   \n  - one\n    - two\n\n"), "What to look at:\n- one\n  - two");
});

test("the title is the first line without list marks", () => {
  assert.equal(titleFor("What to look at:\n- one"), "What to look at");
  assert.equal(titleFor("\n- Landing page"), "Landing page");
  assert.equal(titleFor(""), "Untitled");
  const long = titleFor("Landing page (press Sign out to reach it): Have a sign-up code? under the Sign in buttons");
  assert.ok(long.length <= 61 && long.endsWith("…") && !long.includes(" …"));
});

test("the panel opens each new ask once", () => {
  const ask = { name: "Note", at: 1000 };
  assert.equal(wanted(ask, null, 2000), true);
  assert.equal(wanted(ask, 1000, 2000), false);
  assert.equal(wanted(ask, null, 20000), false);
  assert.equal(wanted(undefined, null), false);
});

test("lines broken to fit the terminal join back up", () => {
  const text = [
    "What I checked: the mod's tests pass, and herdr-app check passes. In the app I selected a line in your",
    "Claude Code pane and the button appeared.",
    "",
    "How it works:",
    "- Where it appears: at the mouse pointer where your drag ends, not centred above the text, because",
    "  Herdr doesn't say where text is on screen.",
    "- Short item.",
    "1. Text colour: in the light theme, blue and grey text fall below the contrast minimum on the hover",
    "   background.",
  ].join("\n");
  assert.equal(tidy(text), [
    "What I checked: the mod's tests pass, and herdr-app check passes. In the app I selected a line in your Claude Code pane and the button appeared.",
    "",
    "How it works:",
    "- Where it appears: at the mouse pointer where your drag ends, not centred above the text, because Herdr doesn't say where text is on screen.",
    "- Short item.",
    "1. Text colour: in the light theme, blue and grey text fall below the contrast minimum on the hover background.",
  ].join("\n"));
});

test("short lines, list items and code stay on their own lines", () => {
  const kept = "Trade-offs it raised:\nOne\nTwo\n- tabs that show counts;\n  - the list sits beside the chosen item;";
  assert.equal(tidy(kept), kept);
  const code = "```\nssh -N -L 4181:127.0.0.1:4181 pc2@pc2 and a long command that fills the line up\nmore\n```";
  assert.equal(tidy(code), code);
});

test("a selection that starts partway through a line still joins up", () => {
  const text = "bright orange with bold white text, and a\n darker orange when you hover over it. It's installed, so you'll see it the next time you\n select text.\n\n Next paragraph.";
  assert.equal(tidy(text), "bright orange with bold white text, and a darker orange when you hover over it. It's installed, so you'll see it the next time you select text.\n\nNext paragraph.");
});

test("an agent's reply marker is left out", () => {
  const text = "⏺ The checkout page is ready to try at\n  http://localhost:3000/checkout.\n\n  What to look at:";
  assert.equal(tidy(text), "The checkout page is ready to try at http://localhost:3000/checkout.\n\nWhat to look at:");
  assert.equal(titleFor(tidy(text)), "The checkout page is ready to try at…");
});

// A fake terminalRows over a few lines of screen text.
const screen = (lines, wrapped = []) => (from, count) => ({
  total: lines.length,
  rows: lines.slice(from, from + count).map((line, i) => ({ cells: [...line].map(ch => ({ text: ch === " " ? "" : ch, wide: false })), wrapped: wrapped.includes(from + i) })),
});

test("selectedText reads the selection off the terminal's rows", () => {
  const read = screen(["$ echo hi", "hello-from-pc2   ", "$ next"]);
  assert.equal(selectedText(read, { start: { row: 1, col: 0 }, end: { row: 1, col: 30 } }), "hello-from-pc2");
  assert.equal(selectedText(read, { start: { row: 0, col: 2 }, end: { row: 1, col: 4 } }), "echo hi\nhello");
  // Dragging upwards gives the same text.
  assert.equal(selectedText(read, { start: { row: 1, col: 4 }, end: { row: 0, col: 2 } }), "echo hi\nhello");
  assert.equal(selectedText(read, null), "");
  assert.equal(selectedText(() => null, { start: { row: 0, col: 0 }, end: { row: 0, col: 3 } }), "");
});

test("selectedText joins rows the terminal wrapped, and counts wide characters as two columns", () => {
  const read = screen(["a long line th", "at wrapped", "next"], [0]);
  assert.equal(selectedText(read, { start: { row: 0, col: 0 }, end: { row: 2, col: 3 } }), "a long line that wrapped\nnext");
  const wide = () => ({ total: 1, rows: [{ cells: [{ text: "日", wide: true }, { text: "x", wide: false }, { text: "y", wide: false }], wrapped: false }] });
  assert.equal(selectedText(wide, { start: { row: 0, col: 2 }, end: { row: 0, col: 3 } }), "xy");
});

test("selectedText reads long selections 128 rows at a time", () => {
  const lines = Array.from({ length: 300 }, (_, i) => `line ${i}`), calls = [];
  const read = (from, count) => { calls.push([from, count]); return screen(lines)(from, count); };
  const text = selectedText(read, { start: { row: 0, col: 0 }, end: { row: 299, col: 20 } });
  assert.equal(text.split("\n").length, 300);
  assert.deepEqual(calls, [[0, 128], [128, 128], [256, 44]]);
});
