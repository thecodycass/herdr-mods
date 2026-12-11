import { test } from "node:test";
import assert from "node:assert/strict";
import { isMaximized, toggleMaximized, MAXIMIZED } from "../mods/changes-plus/panel.js";

// my-main's shape: the terminals beside the panel, where Files shows.
function world() {
  const main = { id: "main", type: "block" };
  const panel = { id: "panel", type: "column", size: { px: 420 }, children: [{ id: "panel-body", type: "stack", active: "files" }] };
  const layout = { id: "root", type: "row", children: [{ id: "sidebar", type: "column" }, { id: "work-body", type: "row", children: [main, panel] }] };
  const store = {};
  const run = (command, args) => {
    const node = { main, panel }[args.id];
    if (command === "layout.hide") node.hidden = true;
    if (command === "layout.show") node.hidden = false;
    if (command === "layout.resize") node.size = args.px ? { px: args.px } : { weight: args.weight };
    if (command === "layout.set") assert.fail("the layout file is left alone");
  };
  return { layout, main, panel, run, shared: k => store[k], setShared: (k, v) => { store[k] = v; }, store };
}

test("double-clicking Files' header fills the window, and again puts it back at its width", () => {
  const w = world();
  toggleMaximized(w.layout, w.run, w.shared, w.setShared);
  assert.equal(w.main.hidden, true);
  assert.deepEqual(w.panel.size, { weight: 1 });
  assert.equal(isMaximized(w.layout), true);
  assert.deepEqual(w.store[MAXIMIZED], { others: ["main"], size: { px: 420 } });
  toggleMaximized(w.layout, w.run, w.shared, w.setShared);
  assert.equal(w.main.hidden, false);
  assert.deepEqual(w.panel.size, { px: 420 });
  assert.equal(w.store[MAXIMIZED], null);
});

test("it uses the same state as the Scratch Pad's copy, so either one puts it back", () => {
  assert.equal(MAXIMIZED, "panel.maximized");
});
