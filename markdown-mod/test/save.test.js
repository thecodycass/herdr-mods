import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { saveText, tooLarge, Changed, Drafts } from "../mods/md-files/save.js";

function machine(content) {
  const path = join(mkdtempSync(join(tmpdir(), "md-files-")), "a.md");
  if (content !== null) writeFileSync(path, content);
  const read = () => existsSync(path) ? readFileSync(path, "utf8") : null;
  return {
    path, read,
    readTextFile: async () => read(),
    writeTextFile: async (_path, text, expected) => {
      if (read() !== expected) throw new Error("stale");
      writeFileSync(path, text);
    },
    hc: async args => {
      const value = name => args.find(arg => arg.startsWith(`--${name}=`))?.slice(name.length + 3);
      const old = value("old"), now = read();
      if (!old || now.split(old).length !== 2) return { code: 1, stdout: "", stderr: "not found once" };
      writeFileSync(path, now.replace(old, () => value("new")));
      return { code: 0, stdout: "", stderr: "" };
    },
    exec: async (command, args) => {
      try { return { code: 0, stdout: execFileSync(command, args, { encoding: "utf8" }), stderr: "" }; }
      catch (error) { return { code: error.status, stdout: "", stderr: String(error.stderr) }; }
    },
  };
}

for (const on of [null, "pc2"]) {
  const where = on ? "another machine" : "this computer";
  const save = (io, base, text) => saveText({ path: io.path, on, base, text }, io);

  test(`saves on ${where}`, async () => {
    const io = machine("old\n");
    await save(io, "old\n", "new $& text\n");
    assert.equal(io.read(), "new $& text\n");
  });

  test(`saves text starting with --- on ${where}`, async () => {
    const io = machine("---\na: 1\n---\n");
    await save(io, "---\na: 1\n---\n", "---\na: 2\n---\n");
    assert.equal(io.read(), "---\na: 2\n---\n");
  });

  test(`refuses to overwrite a file that changed on ${where}`, async () => {
    const io = machine("theirs");
    await assert.rejects(save(io, "old", "mine"), error => error instanceof Changed && error.text === "theirs");
    assert.equal(io.read(), "theirs");
  });

  test(`fills an empty or deleted file on ${where}`, async () => {
    for (const base of ["", null]) {
      const io = machine(base);
      await save(io, base, "--- %s \\n it's");
      assert.equal(io.read(), "--- %s \\n it's");
    }
  });
}

test("counts bytes, not characters", () => {
  assert.equal(tooLarge("a".repeat(400000)), false);
  assert.equal(tooLarge("a".repeat(400001)), true);
  assert.equal(tooLarge("é".repeat(200001)), true);
});

test("unsaved text outlives the panel, per machine and path", () => {
  const items = new Map();
  const storage = {
    get length() { return items.size; }, key: i => [...items.keys()][i],
    getItem: key => items.get(key) ?? null, setItem: (key, value) => items.set(key, value), removeItem: key => items.delete(key),
  };
  const here = { path: "/a.md", on: null }, there = { path: "/a.md", on: "pc2" };
  new Drafts(storage).set(here, "old", "mine");
  const reopened = new Drafts(storage);
  assert.deepEqual(reopened.get(here), { base: "old", text: "mine" });
  assert.equal(reopened.get(there), null);
  reopened.remove(here);
  assert.equal(new Drafts(storage).has(here), false);
});
