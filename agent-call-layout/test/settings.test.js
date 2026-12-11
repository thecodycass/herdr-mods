import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { loadSettings, saveSettings, merge, validate } from "../mods/call/voice/settings.js";
import { seedTemplates, listTemplates, loadTemplate, checkTemplate, formats, STARTERS, templateFiles, saveTemplateFile, copyTemplate } from "../mods/call/voice/templates.js";
import { list } from "../mods/call/voice/setup.js";

const CONFIG = new URL("../mods/call/voice/config.json", import.meta.url).pathname;
function home() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "meetings-home-"));
  return { dir, env: { HOME: dir, MEETINGS_HOME: path.join(dir, "Meetings"), AGENT_CALL_CONFIG: CONFIG, REPOS_FILE: path.join(dir, "repos.json") }, done: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test("the defaults: 20 minutes, $2, 60 replies, 4 per message, recording on, Sonnet 5.5 and GPT-6.2 Sol at medium", () => {
  const h = home();
  try {
    const { settings } = loadSettings({ env: h.env });
    assert.deepEqual([settings.meetings.max_minutes, settings.meetings.warn_minutes, settings.meetings.cost_cap, settings.meetings.max_replies, settings.meetings.replies_per_message, settings.meetings.record], [20, 18, 2, 60, 4, true]);
    assert.deepEqual([settings.llms.claude.model, settings.llms.claude.effort], ["claude-sonnet-5-5", "medium"]);
    assert.deepEqual([settings.llms.codex.model, settings.llms.codex.effort], ["gpt-6.1-sol", "medium"]);
  } finally { h.done(); }
});

test("saved settings go to Documents/Meetings/settings.json, only what differs from the defaults", () => {
  const h = home();
  try {
    assert.deepEqual(saveSettings({ "meetings.max_minutes": 15, "meetings.warn_minutes": 13, "meetings.record": false, "llms.claude.effort": "high", "meetings.cost_cap": 2 }, { env: h.env }), { ok: true, errors: [] });
    const file = JSON.parse(fs.readFileSync(path.join(h.env.MEETINGS_HOME, "settings.json"), "utf8"));
    assert.deepEqual(file, { meetings: { max_minutes: 15, warn_minutes: 13, record: false }, llms: { claude: { effort: "high" } } });
    const { settings } = loadSettings({ env: h.env });
    assert.equal(settings.meetings.max_minutes, 15);
    assert.equal(settings.llms.claude.model, "claude-sonnet-5-5", "the rest of claude's entry is still the default");
    assert.deepEqual(saveSettings({ "meetings.max_minutes": 12 }, { env: h.env }).errors, ["The warning has to come before the end."], "15 to 12 with the warning still at 13");
    saveSettings({ "meetings.max_minutes": 20, "meetings.warn_minutes": 18 }, { env: h.env });
    assert.deepEqual(JSON.parse(fs.readFileSync(path.join(h.env.MEETINGS_HOME, "settings.json"), "utf8")), { meetings: { record: false }, llms: { claude: { effort: "high" } } }, "back to the default: removed");
  } finally { h.done(); }
});

test("bad values are refused and nothing is written", () => {
  const h = home();
  try {
    const r = saveSettings({ "meetings.max_minutes": -3, "meetings.record": "yes", "grok.prices.chat_input_per_million": 0, "llms.nope.model": "x", "llms.claude.model": "" }, { env: h.env });
    assert.equal(r.ok, false);
    assert.equal(r.errors.length, 6, "five bad values, and the warning now comes after a -3 minute end");
    assert.equal(fs.existsSync(path.join(h.env.MEETINGS_HOME, "settings.json")), false);
    assert.deepEqual(validate({ "meetings.warn_minutes": 25 }, loadSettings({ env: h.env }).settings), ["The warning has to come before the end."]);
  } finally { h.done(); }
});

test("a settings.json the person broke is reported, never overwritten", () => {
  const h = home();
  try {
    fs.mkdirSync(h.env.MEETINGS_HOME, { recursive: true });
    fs.writeFileSync(path.join(h.env.MEETINGS_HOME, "settings.json"), "{ oops");
    const loaded = loadSettings({ env: h.env });
    assert.match(loaded.error, /settings\.json/);
    assert.equal(loaded.settings.meetings.max_minutes, 20);
    assert.equal(saveSettings({ "meetings.max_minutes": 10 }, { env: h.env }).ok, false);
    assert.equal(fs.readFileSync(path.join(h.env.MEETINGS_HOME, "settings.json"), "utf8"), "{ oops");
  } finally { h.done(); }
});

test("merge keeps defaults under what the person set", () => {
  assert.deepEqual(merge({ a: { b: 1, c: 2 }, d: [1] }, { a: { c: 3 }, d: [2] }), { a: { b: 1, c: 3 }, d: [2] });
});

test("the starting templates are good, and copied once without overwriting changes", () => {
  const h = home();
  try {
    const dir = path.join(h.env.MEETINGS_HOME, "Templates");
    assert.deepEqual(seedTemplates({ dir }).sort(), ["1-1", "Brainstorm"]);
    const { templates, errors } = listTemplates({ dir });
    assert.deepEqual(errors, []);
    assert.deepEqual(templates.map((t) => t.name), ["1:1", "Brainstorm"]);
    const b = loadTemplate("Brainstorm", { dir });
    assert.equal(b.pick_llms, true);
    assert.deepEqual(b.llms, ["claude", "codex"]);
    assert.deepEqual(Object.keys(formats(b)), ["summary.md", "action-items.md"]);
    fs.writeFileSync(path.join(dir, "1-1", "summary.md"), "MINE");
    assert.deepEqual(seedTemplates({ dir }), []);
    assert.equal(fs.readFileSync(path.join(dir, "1-1", "summary.md"), "utf8"), "MINE");
    fs.rmSync(path.join(dir, "Brainstorm"), { recursive: true });
    assert.deepEqual(seedTemplates({ dir }), ["Brainstorm"], "a missing one comes back");
  } finally { h.done(); }
});

test("a broken template is reported and skipped, never half-read", () => {
  const h = home();
  try {
    const dir = path.join(h.env.MEETINGS_HOME, "Templates");
    seedTemplates({ dir });
    fs.mkdirSync(path.join(dir, "Broken"));
    fs.writeFileSync(path.join(dir, "Broken", "template.json"), "{ nope");
    fs.cpSync(path.join(dir, "Brainstorm"), path.join(dir, "Mine"), { recursive: true });
    fs.rmSync(path.join(dir, "Mine", "summary.md"));
    const { templates, errors } = listTemplates({ dir });
    assert.deepEqual(templates.map((t) => t.folder).sort(), ["1-1", "Brainstorm"]);
    assert.deepEqual(errors.map((e) => e.folder).sort(), ["Broken", "Mine"]);
    assert.match(errors.find((e) => e.folder === "Mine").error, /summary\.md is missing/);
    assert.throws(() => loadTemplate("Broken", { dir }), /can't be used/);
  } finally { h.done(); }
});

test("template checks", () => {
  const good = { name: "X", voice: false, agenda: ["a"], repos: "all", writes: [] };
  assert.deepEqual(checkTemplate(good), []);
  assert.ok(checkTemplate({ ...good, voice: "yes" }).length);
  assert.ok(checkTemplate({ ...good, agenda: [] }).length);
  assert.ok(checkTemplate({ ...good, writes: ["../x.md"] }).length);
  assert.ok(checkTemplate({ ...good, max_replies: -1 }).length);
  assert.ok(fs.existsSync(path.join(STARTERS, "1-1", "template.json")));
});

test("setup list: templates, settings, only what's installed, and repos — for the mod", async () => {
  const h = home();
  try {
    fs.writeFileSync(h.env.REPOS_FILE, JSON.stringify({ repos: [{ name: "tide-tables", github: null, locations: [{ machine: "pc2", path: "/p" }] }, { name: "herdr-mods", github: "a/b", locations: [{ machine: null, path: "/m" }, { machine: "pc2", path: "/n" }] }] }));
    const out = await list({ env: h.env, which: async (cmd) => cmd === "claude" || cmd === "codex" });
    assert.deepEqual(out.templates.map((t) => t.name), ["1:1", "Brainstorm"]);
    assert.deepEqual(out.seeded.sort(), ["1-1", "Brainstorm"]);
    assert.deepEqual(out.llms.filter((l) => l.installed).map((l) => l.id), ["claude", "codex"]);
    assert.deepEqual(out.llms.map((l) => l.id), ["claude", "codex", "gemini", "deepseek"]);
    assert.deepEqual(out.repos, [{ name: "tide-tables", github: null, machines: ["pc2"] }, { name: "herdr-mods", github: "a/b", machines: [null, "pc2"] }]);
    assert.equal(out.settings.meetings.max_minutes, 20);
    assert.equal(out.files.templates, path.join(h.env.MEETINGS_HOME, "Templates"));
  } finally { h.done(); }
});

test("the template editor reads a template's files, template.json first", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tpl-"));
  seedTemplates({ dir });
  const files = templateFiles("Brainstorm", { dir });
  assert.equal(files[0].name, "template.json");
  assert.deepEqual(files.map((f) => f.name).sort(), ["action-items.md", "summary.md", "template.json"]);
  assert.throws(() => templateFiles("../etc", { dir }));
});

test("saving a template checks it first and never overwrites a change made elsewhere", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tpl-"));
  seedTemplates({ dir });
  const file = path.join(dir, "Brainstorm", "template.json"), before = fs.readFileSync(file, "utf8");
  assert.equal(saveTemplateFile("Brainstorm", "template.json", "{ broken", before, { dir }).ok, false);
  const noAgenda = JSON.stringify({ ...JSON.parse(before), agenda: [] });
  assert.equal(saveTemplateFile("Brainstorm", "template.json", noAgenda, before, { dir }).ok, false);
  assert.equal(fs.readFileSync(file, "utf8"), before);
  const shorter = JSON.stringify({ ...JSON.parse(before), max_minutes: 15 }, null, 2);
  assert.deepEqual(saveTemplateFile("Brainstorm", "template.json", shorter, before, { dir }), { ok: true, errors: [] });
  assert.equal(JSON.parse(fs.readFileSync(file, "utf8")).max_minutes, 15);
  const stale = saveTemplateFile("Brainstorm", "template.json", before, before, { dir });
  assert.equal(stale.ok, false);
  assert.match(stale.errors[0], /changed on disk/);
  assert.equal(saveTemplateFile("Brainstorm", "run.sh", "x", null, { dir }).ok, false);
  assert.ok(saveTemplateFile("Brainstorm", "summary.md", "# New", fs.readFileSync(path.join(dir, "Brainstorm", "summary.md"), "utf8"), { dir }).ok);
});

test("duplicating a template gives it the new name and leaves the original", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "tpl-"));
  seedTemplates({ dir });
  const r = copyTemplate("Brainstorm", "Design review", { dir });
  assert.deepEqual(r, { ok: true, errors: [], folder: "Design review" });
  assert.equal(loadTemplate("Design review", { dir }).name, "Design review");
  assert.equal(loadTemplate("Brainstorm", { dir }).name, "Brainstorm");
  assert.equal(copyTemplate("Brainstorm", "Design review", { dir }).ok, false);
  assert.equal(copyTemplate("Brainstorm", "  ", { dir }).ok, false);
  assert.deepEqual(listTemplates({ dir }).errors, []);
});

test("past meetings are listed newest first, with their Markdown files in reading order", async () => {
  const { listMeetings, readMeeting } = await import("../mods/call/voice/past.js");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "meet-"));
  const make = (folder, files) => { fs.mkdirSync(path.join(root, folder)); for (const f of files) fs.writeFileSync(path.join(root, folder, f), `# ${f}`); };
  make("2026-12-07 22-10 Brainstorm", ["cost.md", "summary.md", "transcript.md", "meeting.json"]);
  make("2026-12-07 22-50 1-1", ["transcript.md", "notes.md"]);
  make("2026-12-07 22-50 1-1 (2)", ["cost.md"]);
  make("Templates", ["x.md"]);
  fs.writeFileSync(path.join(root, "costs.csv"), "");
  const list = listMeetings(root);
  assert.deepEqual(list.map((m) => m.folder), ["2026-12-07 22-50 1-1 (2)", "2026-12-07 22-50 1-1", "2026-12-07 22-10 Brainstorm"]);
  assert.deepEqual(list[2], { folder: "2026-12-07 22-10 Brainstorm", template: "Brainstorm", date: "2026-12-07", time: "22:10", files: ["transcript.md", "summary.md", "cost.md"] });
  const one = readMeeting(root, "2026-12-07 22-50 1-1");
  assert.deepEqual(one.files.map((f) => f.name), ["transcript.md", "notes.md"]);
  assert.equal(one.files[0].text, "# transcript.md");
  assert.throws(() => readMeeting(root, "../etc"));
  assert.throws(() => readMeeting(root, "Templates"));
  assert.deepEqual(listMeetings(path.join(root, "missing")), []);
});
