import { test } from "node:test";
import assert from "node:assert/strict";
import { toggle } from "../mods/scratchpad/panel.js";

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
