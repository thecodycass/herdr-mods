import { test } from "node:test";
import assert from "node:assert/strict";
import { surfaces } from "../mods/call/palette.js";

test("without glass, the call keeps its solid look", () => {
  const solid = surfaces(false);
  for (const color of Object.values(solid)) assert.match(color, /^#[0-9a-f]{6}$/i);
});

test("with glass, every surface lets the layout's background show through", () => {
  for (const color of Object.values(surfaces(true))) assert.match(color, /^#[0-9a-f]{6}[0-9a-e][0-9a-f]$/i);
});

test("glass and solid name the same surfaces", () => {
  assert.deepEqual(Object.keys(surfaces(true)).sort(), Object.keys(surfaces(false)).sort());
});

test("changing one view's colors doesn't change another's", () => {
  const one = surfaces(true);
  one.tile = "#ff0000";
  assert.notEqual(surfaces(true).tile, "#ff0000");
});
