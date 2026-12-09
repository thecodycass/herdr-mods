import { test } from "node:test";
import assert from "node:assert/strict";
import { toggle, isMaximized, maximize, restore } from "../mods/scratchpad/panel.js";

// Clicks the button, and says which panel is showing afterwards.
function click({ hidden, active }) {
  const body = { id: "panel-body", active }, panel = { id: "panel", hidden, children: [body] };
  toggle({ id: "root", children: [panel] }, (command, args) => {
    if (command === "layout.select") body.active = args.child;
    if (command === "layout.show") panel.hidden = false;
    if (command === "layout.hide") panel.hidden = true;
  });
  return panel.hidden ? null : body.active;
}

test("the button opens the scratch pad", () => {
  assert.equal(click({ hidden: true, active: "files" }), "scratchpad");
});

test("the button switches from Files to the scratch pad", () => {
  assert.equal(click({ hidden: false, active: "files" }), "scratchpad");
});

test("the button closes the scratch pad when it's open", () => {
  assert.equal(click({ hidden: false, active: "scratchpad" }), null);
});

// A layout like my-main: the terminals beside the panel, which has a max.
function world({ hidden = false } = {}) {
  const main = { id: "main", type: "block" };
  const panel = { id: "panel", type: "column", hidden, size: { px: 420 }, min: 280, max: 900, children: [{ id: "panel-body", type: "stack", active: "scratchpad" }] };
  const layout = { id: "root", type: "row", children: [{ id: "sidebar", type: "column" }, { id: "work-body", type: "row", children: [main, panel] }] };
  const ran = [];
  const run = (command, args) => {
    ran.push([command, args]);
    const node = id => [layout, ...layout.children, ...layout.children[1].children].find(n => n.id === id);
    if (command === "layout.hide") node(args.id).hidden = true;
    if (command === "layout.show") node(args.id).hidden = false;
    if (command === "layout.resize") node(args.id).size = args.px ? { px: args.px } : { weight: args.weight };
  };
  return { layout, main, panel, run, ran };
}

test("maximizing hides what's beside the panel, and restoring puts it all back", () => {
  const w = world();
  assert.equal(isMaximized(w.layout), false);
  const saved = maximize(w.layout, w.run);
  assert.deepEqual(saved, { others: ["main"], size: { px: 420 } });
  assert.equal(w.main.hidden, true);
  assert.deepEqual(w.panel.size, { weight: 1 });
  assert.ok(!w.ran.some(([c]) => c === "layout.set"), "the layout file is left alone");
  assert.equal(isMaximized(w.layout), true);
  assert.equal(maximize(w.layout, w.run), null, "already maximized");
  restore(w.layout, w.run, saved);
  assert.equal(w.main.hidden, false);
  assert.deepEqual(w.panel.size, { px: 420 });
  assert.equal(isMaximized(w.layout), false);
});

test("restoring without what maximize saved shows everything beside the panel at the usual width", () => {
  const w = world();
  maximize(w.layout, w.run);
  restore(w.layout, w.run, null);
  assert.equal(w.main.hidden, false);
  assert.deepEqual(w.panel.size, { px: 368 });
});

test("a closed panel isn't maximized, and closing a maximized one shows the terminals again", () => {
  assert.equal(maximize(world({ hidden: true }).layout, () => assert.fail("nothing to do")), null);
  const w = world();
  const saved = maximize(w.layout, w.run);
  toggle(w.layout, w.run, saved);
  assert.equal(w.panel.hidden, true);
  assert.equal(w.main.hidden, false);
  assert.deepEqual(w.panel.size, { px: 420 });
});

test("it uses the same state as the Files+ mod's copy, so either one puts it back", async () => {
  const { MAXIMIZED, toggleMaximized } = await import("../mods/scratchpad/panel.js");
  assert.equal(MAXIMIZED, "panel.maximized");
  const w = world(), store = {};
  toggleMaximized(w.layout, w.run, k => store[k], (k, v) => { store[k] = v; });
  assert.deepEqual(store[MAXIMIZED], { others: ["main"], size: { px: 420 } });
  toggleMaximized(w.layout, w.run, k => store[k], (k, v) => { store[k] = v; });
  assert.equal(w.main.hidden, false);
  assert.equal(store[MAXIMIZED], null);
});
