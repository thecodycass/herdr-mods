import { test } from "node:test";
import assert from "node:assert/strict";
import { githubName, isListed, mergeRepo, formatRepos, findRepo, addAgentRepos } from "../mods/agent-views/repos.js";

// The file as the person wrote it (the same layout as ~/.config/herdr-app/repos.json).
const SEED = `{
  "about": "Repos Herdr mods know about. Added by hand or when an agent starts in a new repo. Edit freely.",
  "repos": [
    {
      "name": "tide-tables",
      "github": null,
      "locations": [{ "machine": "pc2", "path": "/home/pc2/tide-tables/tide-tables" }],
      "added": "2026-12-07",
      "source": "manual"
    },
    {
      "name": "herdr-mods",
      "github": "thecodycass/herdr-mods",
      "locations": [{ "machine": null, "path": "/Users/me/GitHub/herdr-mods" }],
      "added": "2026-12-07",
      "source": "manual"
    },
    {
      "name": "weather-notes",
      "github": "example-org/weather-notes",
      "locations": [
        { "machine": null, "path": "/Users/me/GitHub/weather-notes" },
        { "machine": "pc2", "path": "/home/pc2/weather-notes" }
      ],
      "added": "2026-12-07",
      "source": "manual"
    }
  ]
}
`;

// A fake git on fake machines: repos[machine][folder] = { root, origin }. Records every call.
function fakeExec(repos) {
  const calls = [];
  const exec = async (cmd, args, opts) => {
    calls.push({ cmd, args, on: opts?.on ?? null });
    const box = repos[opts?.on ?? "mac"] ?? {};
    const folder = args[1];
    if (args[2] === "rev-parse") {
      const hit = Object.values(box).find((r) => folder === r.root || folder.startsWith(r.root + "/"));
      return hit ? { code: 0, stdout: hit.root + "\n", stderr: "" } : { code: 128, stdout: "", stderr: "fatal: not a git repository" };
    }
    if (args[2] === "remote") {
      const hit = Object.values(box).find((r) => r.root === folder);
      return hit?.origin ? { code: 0, stdout: hit.origin + "\n", stderr: "" } : { code: 2, stdout: "", stderr: "error: No such remote 'origin'" };
    }
    return { code: 1, stdout: "", stderr: "" };
  };
  return { exec, calls };
}

function fakeFile(text) {
  const f = { text, writes: 0 };
  f.io = (exec) => ({
    exec,
    read: async () => f.text,
    write: async (next, expected) => { if (expected !== f.text) throw new Error("stale"); f.text = next; f.writes++; },
  });
  return f;
}

test("GitHub remotes give owner/name; others give nothing", () => {
  assert.equal(githubName("git@github.com:example-org/beach-map.git"), "example-org/beach-map");
  assert.equal(githubName("https://github.com/thecodycass/herdr-mods.git"), "thecodycass/herdr-mods");
  assert.equal(githubName("https://github.com/thecodycass/herdr-mods"), "thecodycass/herdr-mods");
  assert.equal(githubName("https://token@github.com/a/b.git"), "a/b");
  assert.equal(githubName("ssh://git@github.com/a/b.git"), "a/b");
  assert.equal(githubName("git@gitlab.com:a/b.git"), null);
  assert.equal(githubName("/srv/git/tide-tables.git"), null);
  assert.equal(githubName(null), null);
});

test("the file is written back exactly as it was laid out", () => {
  assert.equal(formatRepos(JSON.parse(SEED)), SEED);
});

test("a folder inside a listed repo on the same machine is listed; the same path elsewhere isn't", () => {
  const file = JSON.parse(SEED);
  assert.equal(isListed(file, null, "/Users/me/GitHub/herdr-mods"), true);
  assert.equal(isListed(file, null, "/Users/me/GitHub/herdr-mods/agent-call-layout"), true);
  assert.equal(isListed(file, null, "/Users/me/GitHub/herdr-mods-old"), false);
  assert.equal(isListed(file, "pc2", "/Users/me/GitHub/herdr-mods"), false);
  assert.equal(isListed(file, "pc2", "/home/pc2/tide-tables/tide-tables/src"), true);
});

test("a repo listed from the other machine gets the new place, and nothing else changes", () => {
  const file = JSON.parse(SEED);
  const next = mergeRepo(file, { machine: "pc2", root: "/home/pc2/herdr-mods", github: "TheCodyCass/herdr-mods" }, "2026-12-08");
  const r = next.repos.find((x) => x.name === "herdr-mods");
  assert.deepEqual(r.locations, [{ machine: null, path: "/Users/me/GitHub/herdr-mods" }, { machine: "pc2", path: "/home/pc2/herdr-mods" }]);
  assert.equal(r.added, "2026-12-07");
  assert.equal(r.source, "manual");
  assert.equal(next.repos.length, 3);
  assert.deepEqual(JSON.parse(SEED), file, "the input isn't changed");
});

test("a new repo is added at the end, marked auto", () => {
  const next = mergeRepo(JSON.parse(SEED), { machine: null, root: "/Users/me/GitHub/beach-map/", github: "example-org/beach-map" }, "2026-12-08");
  assert.deepEqual(next.repos.at(-1), { name: "beach-map", github: "example-org/beach-map", locations: [{ machine: null, path: "/Users/me/GitHub/beach-map" }], added: "2026-12-08", source: "auto" });
});

test("a repo without GitHub isn't matched by name: it gets its own entry with a different name", () => {
  const next = mergeRepo(JSON.parse(SEED), { machine: null, root: "/Users/me/tide-tables", github: null }, "2026-12-08");
  assert.equal(next.repos.length, 4);
  assert.equal(next.repos.find((r) => r.name === "tide-tables").locations.length, 1);
  assert.equal(next.repos.at(-1).name, "tide-tables (mac)");
});

test("an already-listed place changes nothing", () => {
  assert.equal(mergeRepo(JSON.parse(SEED), { machine: "pc2", root: "/home/pc2/weather-notes", github: "example-org/weather-notes" }, "x"), null);
});

test("findRepo asks git on the agent's machine", async () => {
  const { exec, calls } = fakeExec({ pc2: { a: { root: "/home/pc2/x", origin: "git@github.com:o/x.git" } } });
  assert.deepEqual(await findRepo(exec, "/home/pc2/x/src", "pc2"), { root: "/home/pc2/x", origin: "git@github.com:o/x.git" });
  assert.ok(calls.every((c) => c.on === "pc2" && c.cmd === "git"));
  assert.equal(await findRepo(exec, "/tmp", "pc2"), null);
  assert.equal(await findRepo(async () => { throw new Error("unreachable"); }, "/x", "pc2"), null);
});

test("agents in new repos are added to the file, on their machines", async () => {
  const f = fakeFile(SEED);
  const { exec } = fakeExec({
    mac: { main: { root: "/Users/me/GitHub/beach-map", origin: "git@github.com:example-org/beach-map.git" } },
    pc2: { mods: { root: "/home/pc2/herdr-mods", origin: "https://github.com/thecodycass/herdr-mods.git" }, local: { root: "/home/pc2/scratch", origin: null } },
  });
  const added = await addAgentRepos([
    { machine: null, cwd: "/Users/me/GitHub/beach-map/web" },
    { machine: "pc2", cwd: "/home/pc2/herdr-mods" },
    { machine: "pc2", cwd: "/home/pc2/scratch" },
  ], f.io(exec), new Set(), "2026-12-08");
  assert.deepEqual(added, ["beach-map", "herdr-mods", "scratch"]);
  const file = JSON.parse(f.text);
  assert.equal(file.about, JSON.parse(SEED).about);
  assert.deepEqual(file.repos.find((r) => r.name === "herdr-mods").locations.map((l) => l.machine), [null, "pc2"]);
  assert.deepEqual(file.repos.find((r) => r.name === "scratch"), { name: "scratch", github: null, locations: [{ machine: "pc2", path: "/home/pc2/scratch" }], added: "2026-12-08", source: "auto" });
  assert.equal(formatRepos(file), f.text, "still in the hand-written layout");
  assert.ok(f.text.startsWith(SEED.slice(0, SEED.indexOf("    {\n      \"name\": \"herdr-mods\""))), "what came before is untouched");
});

test("folders that aren't git repos, or are already listed, are skipped and not asked again", async () => {
  const f = fakeFile(SEED);
  const { exec, calls } = fakeExec({});
  const tried = new Set();
  const agents = [{ machine: null, cwd: "/Users/me/Downloads" }, { machine: null, cwd: "/Users/me/GitHub/herdr-mods/x" }];
  assert.deepEqual(await addAgentRepos(agents, f.io(exec), tried), []);
  assert.equal(calls.length, 1, "git only for the unlisted folder");
  await addAgentRepos(agents, f.io(exec), tried);
  assert.equal(calls.length, 1, "nothing asked twice");
  assert.equal(f.writes, 0);
  assert.equal(f.text, SEED);
});

test("a file the person broke, or that's missing, is left alone", async () => {
  const { exec, calls } = fakeExec({ mac: { a: { root: "/r", origin: null } } });
  for (const text of ["{ not json", null, "{\"repos\": 3}"]) {
    const f = fakeFile(text);
    assert.deepEqual(await addAgentRepos([{ machine: null, cwd: "/r" }], f.io(exec), new Set()), []);
    assert.equal(f.writes, 0);
    assert.equal(f.text, text);
  }
  assert.equal(calls.length, 0);
});

test("if the person edits the file meanwhile, nothing is overwritten and it's tried again later", async () => {
  const f = fakeFile(SEED);
  const { exec } = fakeExec({ mac: { a: { root: "/r", origin: null } } });
  const io = f.io(exec);
  const edited = SEED.replace("Edit freely.", "Edit freely. (mine)");
  const tried = new Set();
  await assert.rejects(addAgentRepos([{ machine: null, cwd: "/r" }], { ...io, read: async () => { const t = f.text; f.text = edited; return t; } }, tried), /stale/);
  assert.equal(f.text, edited);
  assert.deepEqual(await addAgentRepos([{ machine: null, cwd: "/r" }], io, tried, "2026-12-08"), ["r"]);
  assert.match(f.text, /\(mine\)/);
});
