import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { locate } from "../mods/md-files/locate.js";

const home = realpathSync(mkdtempSync(join(tmpdir(), "locate-")));
mkdirSync(join(home, "app/my docs"), { recursive: true });
writeFileSync(join(home, "app/my docs/a.md"), "");
writeFileSync(join(home, "app/main.js"), "");
const exec = async (command, args, { cwd }) => {
  const { status, stdout } = spawnSync(command, args, { cwd, encoding: "utf8", env: { ...process.env, HOME: home } });
  return { code: status, stdout };
};
const click = (raw, line) => locate({ link: { raw, line, path: null }, source: { cwd: join(home, "app"), machine: "server" } }, exec);

test("finds a file however its path was written", async () => {
  const file = join(home, "app/my docs/a.md");
  assert.equal(await click(file), file);
  assert.equal(await click("my docs/a.md"), file);
  assert.equal(await click("~/app/my docs/a.md"), file);
  assert.equal(await click(`file://server${home}/app/my%20docs/a.md`), file);
});

test("a line number isn't part of the file's name", async () => {
  for (const raw of ["main.js:42", "main.js:42:7", "main.js:5-12", "main.js#L42"]) assert.equal(await click(raw, 42), join(home, "app/main.js"));
});

test("folders and missing files aren't opened", async () => {
  assert.equal(await click("my docs"), null);
  assert.equal(await click("gone.md"), null);
});
