import { test } from "node:test";
import assert from "node:assert/strict";
import { plan, HOME } from "../mods/agent-views/views.js";

const ALL = ["main", "my-main", "call", "board", "win98"];

test("Agent Call and Agent Board open their layouts", () => {
  assert.equal(plan("call", "my-main", undefined, ALL).target, "call");
  assert.equal(plan("board", "my-main", undefined, ALL).target, "board");
});

test("opening a view from your own layout remembers it", () => {
  assert.equal(plan("board", "win98", "my-main", ALL).remember, "win98");
});

test("moving between Call and Board keeps what Back remembers", () => {
  assert.equal(plan("board", "call", "win98", ALL).remember, "win98");
});

test("Back returns to the remembered layout", () => {
  assert.equal(plan("back", "board", "win98", ALL).target, "win98");
});

test("Back falls back to my-main when nothing usable is remembered", () => {
  assert.equal(plan("back", "board", undefined, ALL).target, HOME);
  assert.equal(plan("back", "board", "deleted-layout", ALL).target, HOME);
  assert.equal(plan("back", "board", "call", ALL).target, HOME);
});

test("Back picks another layout when my-main doesn't exist", () => {
  assert.equal(plan("back", "board", undefined, ["main", "call", "board"]).target, "main");
});

test("an unknown part does nothing", () => {
  assert.equal(plan("nope", "my-main", undefined, ALL), null);
});
