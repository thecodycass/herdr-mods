#!/usr/bin/env node
// What the Call mod asks the meeting side for, since a mod can't read Documents or check installs itself.
//   node setup.js list            -> JSON: templates (copied there on first run), broken ones, settings,
//                                    installed LLMs, repos from repos.json, and where the files are
//   node setup.js save '<json>'   -> JSON { ok, errors }: saves Settings changes, e.g. {"meetings.max_minutes": 15}
//   node setup.js files <folder>  -> JSON { files: [{ name, text }] }: a template's files, for the editor
//   node setup.js write <folder> <file> <text> <expected>  -> JSON { ok, errors }: saves one, checked first
//   node setup.js copy <folder> <new name>                 -> JSON { ok, errors, folder }: a new template from one
//   node setup.js meetings          -> JSON { ok, root, meetings: [{ folder, template, date, time, files }] }, newest first
//   node setup.js meeting <folder>  -> JSON { ok, folder, path, files: [{ name, text }] }: its Markdown files
//   node setup.js react <terminal> <emoji>  -> JSON { ok }: passes a reaction to the meeting in that terminal
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { loadSettings, saveSettings, settingsPath, meetingsHome } from "./settings.js";
import { seedTemplates, listTemplates, templatesDir, templateFiles, saveTemplateFile, copyTemplate } from "./templates.js";
import { installedLlms } from "./llm.js";
import { listMeetings, readMeeting } from "./past.js";
import { addReaction } from "./reactions.js";
import { expandHome } from "./meeting.js";

export const reposPath = (env = process.env) => env.REPOS_FILE ?? path.join(env.HERDR_APP_HOME ?? path.join(env.HOME ?? os.homedir(), ".config", "herdr-app"), "repos.json");

export function readRepos(file = reposPath()) {
  try {
    const j = JSON.parse(fs.readFileSync(file, "utf8"));
    return { repos: (j.repos ?? []).filter((r) => r?.name && Array.isArray(r.locations)), error: null };
  } catch (e) {
    return { repos: [], error: e.code === "ENOENT" ? null : `repos.json: ${e.message}` };
  }
}

export async function list({ env = process.env, which } = {}) {
  let seeded = [], seedError = null;
  try { seeded = seedTemplates({ dir: templatesDir(env) }); } catch (e) { seedError = e.message; }
  const { templates, errors } = listTemplates({ dir: templatesDir(env) });
  const { settings, error } = loadSettings({ env });
  const repos = readRepos(reposPath(env));
  return {
    templates: templates.map(({ path: _p, ...t }) => t),
    template_errors: [...errors, ...(seedError ? [{ folder: "", error: seedError }] : [])],
    seeded,
    settings,
    settings_error: error,
    llms: await installedLlms(settings.llms, which),
    repos: repos.repos.map((r) => ({ name: r.name, github: r.github ?? null, machines: r.locations.map((l) => l.machine ?? null) })),
    repos_error: repos.error,
    files: { home: meetingsHome(env), templates: templatesDir(env), settings: settingsPath(env), repos: reposPath(env) },
  };
}

async function main() {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === "list") return console.log(JSON.stringify(await list()));
  if (cmd === "save") {
    let changes;
    try { changes = JSON.parse(arg ?? ""); } catch { return console.log(JSON.stringify({ ok: false, errors: ["The changes weren't valid JSON."] })); }
    return console.log(JSON.stringify(saveSettings(changes)));
  }
  const dir = templatesDir();
  const answer = (f) => { try { console.log(JSON.stringify(f())); } catch (e) { console.log(JSON.stringify({ ok: false, errors: [String(e?.message ?? e)] })); } };
  // Where meetings are saved: the Meetings folder setting, as the meeting program uses it.
  const root = process.env.MEETINGS_HOME ?? expandHome(loadSettings().settings.meetings?.folder ?? meetingsHome());
  if (cmd === "react") { const [, terminal, emoji] = process.argv.slice(2); return answer(() => { addReaction(terminal, emoji); return { ok: true }; }); }
  if (cmd === "meetings") return answer(() => ({ ok: true, root, meetings: listMeetings(root) }));
  if (cmd === "meeting") return answer(() => ({ ok: true, ...readMeeting(root, arg) }));
  if (cmd === "files") return answer(() => ({ ok: true, files: templateFiles(arg, { dir }) }));
  if (cmd === "write") { const [, folder, file, text, expected] = process.argv.slice(2); return answer(() => saveTemplateFile(folder, file, text ?? "", expected ?? null, { dir })); }
  if (cmd === "copy") { const [, from, name] = process.argv.slice(2); return answer(() => copyTemplate(from, name, { dir })); }
  console.error("Usage: setup.js list | save '<json>' | files <folder> | write <folder> <file> <text> <expected> | copy <folder> <name>");
  process.exit(2);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) main();
