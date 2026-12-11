import { test } from "node:test";
import assert from "node:assert/strict";
import { countText, lineAt, lineStarts, marks, matches, nearest, pieces, replaceAll, step } from "../mods/changes-plus/find.js";

test("find matches every place the text appears, ignoring case, and takes it literally", () => {
  assert.deepEqual(matches("Foo bar foo FOO", "foo"), [{ start: 0, end: 3 }, { start: 8, end: 11 }, { start: 12, end: 15 }]);
  assert.deepEqual(matches("a.b axb (c)", "a.b"), [{ start: 0, end: 3 }], "a dot is a dot");
  assert.deepEqual(matches("f(x) + g(x)", "(x)").length, 2);
  assert.deepEqual(matches("anything", ""), []);
  assert.equal(matches("aaaa", "a", 2).length, 2, "stops at the limit");
});

test("it starts at the first match after the cursor and goes round at either end", () => {
  const hits = matches("one two one two one", "one");
  assert.equal(nearest(hits, 0), 0);
  assert.equal(nearest(hits, 5), 1);
  assert.equal(nearest(hits, 100), 0, "past the last one: back to the first");
  assert.equal(step(2, 1, 3), 0);
  assert.equal(step(0, -1, 3), 2);
  assert.equal(step(0, 1, 0), 0);
});

test("the bar says where you are, and highlights split the text around each match", () => {
  assert.equal(countText(1, 7, "x"), "2 of 7");
  assert.equal(countText(0, 0, "x"), "No results");
  assert.equal(countText(0, 0, ""), "");
  assert.deepEqual(marks("Find the find", "find"), [{ text: "Find", hit: true }, { text: " the ", hit: false }, { text: "find", hit: true }]);
  assert.deepEqual(marks("nothing", "zzz"), [{ text: "nothing", hit: false }]);
});

test("the highlighted text knows its lines, keeps indents, and marks the current match", () => {
  const text = "  if (a) {\n\tfoo(a); FOO\n}", hits = matches(text, "foo"), starts = lineStarts(text);
  assert.deepEqual(starts, [0, 11, 24]);
  assert.equal(lineAt(starts, hits[1].start), 1);
  assert.equal(lineAt(starts, 0), 0);
  assert.deepEqual(pieces("\tfoo(a); FOO", 11, hits, hits[1]), [
    { text: "    ", hit: false, current: false }, { text: "foo", hit: true, current: false },
    { text: "(a); ", hit: false, current: false }, { text: "FOO", hit: true, current: true }]);
  assert.deepEqual(pieces("plain words", 0, [], null).map(p => p.text), ["plain ", "words"], "words wrap separately");
});

test("replace all swaps every match at once, even for something that contains the text", () => {
  assert.equal(replaceAll("a cat, a Cat", matches("a cat, a Cat", "cat"), "dog"), "a dog, a dog");
  assert.equal(replaceAll("aa", matches("aa", "a"), "aa"), "aaaa");
});
