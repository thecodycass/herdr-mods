import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { SCRIPT, byFile, parse } from "../mods/md-files/search.js";

const run = (dir, query) => parse(execFileSync("sh", ["-c", SCRIPT, "files", dir, query], { encoding: "utf8" }), query);

function folder(git) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "search-"));
  const write = (name, text) => { fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true }); fs.writeFileSync(path.join(dir, name), text); };
  write("notes/shopping-list.md", "Milk\nEggs\nmore milk\n");
  write("src/cart.js", "// the shopping cart\nexport const total = 0;\n");
  write("node_modules/pkg/milk.js", "milk");
  write("build/milk.txt", "milk");
  if (git) { write(".gitignore", "build/\nnode_modules/\n"); execFileSync("git", ["init", "-q", dir]); }
  return dir;
}

test("finds files by name, own name first, and lines by what's in them, in a git repo or not", () => {
  for (const git of [true, false]) {
    const dir = folder(git), found = run(dir, "shopping");
    assert.deepEqual(found.names, ["notes/shopping-list.md"]);
    assert.deepEqual(found.lines, [{ path: "src/cart.js", line: 1, text: "// the shopping cart" }]);
    const milk = run(dir, "MILK");
    assert.deepEqual(milk.lines.map(l => `${l.path}:${l.line}`).sort(), git ? ["notes/shopping-list.md:1", "notes/shopping-list.md:3"] : ["build/milk.txt:1", "notes/shopping-list.md:1", "notes/shopping-list.md:3"],
      "ignored files are skipped in a repo; node_modules always");
    assert.ok(!milk.names.some(n => n.startsWith("node_modules")));
  }
});

test("names match every word, with files named for it before those in a folder named for it", () => {
  const out = "a/cart/index.js\0b/cart.js\0c/other.js\0\x01";
  assert.deepEqual(parse(out, "cart").names, ["b/cart.js", "a/cart/index.js"]);
  assert.deepEqual(parse(out, "cart index").names, ["a/cart/index.js"]);
  assert.deepEqual(byFile([{ path: "a", line: 1 }, { path: "b", line: 2 }, { path: "a", line: 3 }]).map(g => [g.path, g.lines.length]), [["a", 2], ["b", 1]]);
});
