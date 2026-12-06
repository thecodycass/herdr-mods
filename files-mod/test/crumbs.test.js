import { test } from "node:test";
import assert from "node:assert/strict";
import { crumbs } from "../mods/md-files/crumbs.js";

const labels = list => list.map(c => c.label);

test("a folder in the home folder starts at ~, and each leads to its folder", () => {
  assert.deepEqual(crumbs("/Users/me/code", "/Users/me"), [
    { label: "~", path: "/Users/me" },
    { label: "code", path: "/Users/me/code" },
  ]);
});

test("a folder outside the home folder starts at /", () => {
  assert.deepEqual(labels(crumbs("/etc/ssh", "/Users/me")), ["/", "etc", "ssh"]);
  assert.deepEqual(labels(crumbs("/Users/meg", "/Users/me")), ["/", "Users", "meg"]);
});

test("a long path keeps the top and the last three folders", () => {
  const list = crumbs("/Users/me/a/b/c/d", "/Users/me");
  assert.deepEqual(labels(list), ["~", "…", "b", "c", "d"]);
  assert.equal(list[1].path, null);
  assert.equal(list[2].path, "/Users/me/a/b");
});

test("without a known home folder it starts at /", () => {
  assert.deepEqual(labels(crumbs("/home/pc2", null)), ["/", "home", "pc2"]);
  assert.deepEqual(labels(crumbs("/", null)), ["/"]);
});
