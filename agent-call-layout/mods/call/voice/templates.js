// Meeting templates: ~/Documents/Meetings/Templates/<folder>/template.json and its Markdown formats.
// The mod ships starting templates in ./templates; the first run copies them there. It never
// overwrites one the person has: a mod update brings new templates, not changed ones.
import nodeFs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { meetingsHome } from "./settings.js";

export const STARTERS = path.join(path.dirname(fileURLToPath(import.meta.url)), "templates");
export const templatesDir = (env = process.env) => path.join(meetingsHome(env), "Templates");

export function seedTemplates({ dir = templatesDir(), starters = STARTERS, fs = nodeFs } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const added = [];
  for (const name of fs.readdirSync(starters)) {
    const from = path.join(starters, name), to = path.join(dir, name);
    if (!fs.statSync(from).isDirectory() || fs.existsSync(to)) continue;
    fs.cpSync(from, to, { recursive: true });
    added.push(name);
  }
  return added;
}

const isNum = (v) => typeof v === "number" && Number.isFinite(v) && v > 0;
const isStrings = (v) => Array.isArray(v) && v.every((x) => typeof x === "string" && x.trim());

// Checks a template.json. Returns problems, empty when it can be used.
export function checkTemplate(t, files = []) {
  const p = [];
  if (!t || typeof t !== "object" || Array.isArray(t)) return ["template.json isn't an object"];
  if (typeof t.name !== "string" || !t.name.trim()) p.push("name is missing");
  if (t.about != null && typeof t.about !== "string") p.push("about must be text");
  if (typeof t.voice !== "boolean") p.push("voice must be true or false");
  if (!isStrings(t.agenda) || !t.agenda.length) p.push("agenda must be a list of items");
  if (t.repos !== "all" && !isStrings(t.repos ?? [])) p.push('repos must be "all" or a list of repo names');
  if (t.pick_llms != null && typeof t.pick_llms !== "boolean") p.push("pick_llms must be true or false");
  if (t.llms != null && !isStrings(t.llms)) p.push("llms must be a list of LLM ids");
  for (const k of ["replies_per_message", "max_replies", "cost_cap", "max_minutes"]) if (t[k] != null && !isNum(t[k])) p.push(`${k} must be a positive number`);
  if (!isStrings(t.writes ?? [])) p.push("writes must be a list of file names");
  for (const f of t.writes ?? []) {
    if (typeof f !== "string" || f.includes("/") || !f.endsWith(".md")) p.push(`writes: ${f} must be a .md file name`);
    else if (!files.includes(f)) p.push(`writes: ${f} is missing from the template folder`);
  }
  return p;
}

// Every template, and the ones that can't be used with why. A broken one is skipped, never half-read.
export function listTemplates({ dir = templatesDir(), fs = nodeFs } = {}) {
  const templates = [], errors = [];
  if (!fs.existsSync(dir)) return { templates, errors };
  for (const folder of fs.readdirSync(dir).sort()) {
    const full = path.join(dir, folder);
    if (folder.startsWith(".") || !fs.statSync(full).isDirectory()) continue;
    let t;
    try { t = JSON.parse(fs.readFileSync(path.join(full, "template.json"), "utf8")); }
    catch (e) { errors.push({ folder, error: e.code === "ENOENT" ? "no template.json" : `template.json: ${e.message}` }); continue; }
    const problems = checkTemplate(t, fs.readdirSync(full));
    if (problems.length) { errors.push({ folder, error: problems.join("; ") }); continue; }
    templates.push({ ...t, folder, path: full });
  }
  // 1:1 first, then by name.
  templates.sort((a, b) => (a.name === "1:1" ? -1 : b.name === "1:1" ? 1 : a.name.localeCompare(b.name)));
  return { templates, errors };
}

export function loadTemplate(folder, { dir = templatesDir(), fs = nodeFs } = {}) {
  const { templates, errors } = listTemplates({ dir, fs });
  const t = templates.find((x) => x.folder === folder || x.name === folder);
  if (t) return t;
  const e = errors.find((x) => x.folder === folder);
  throw new Error(e ? `The ${folder} template can't be used: ${e.error}` : `No template called ${folder}`);
}

// The template's Markdown formats, by file name, for the write-up.
export function formats(t, { fs = nodeFs } = {}) {
  return Object.fromEntries((t.writes ?? []).map((f) => [f, fs.readFileSync(path.join(t.path, f), "utf8")]));
}

// --- Editing, for the template editor in the Call mod ---------------------------------------

const EDITABLE_FILE = /^[^/\\]+\.(md|json)$/;
const folderOf = (dir, folder) => {
  if (typeof folder !== "string" || !folder || folder.startsWith(".") || /[/\\]/.test(folder)) throw new Error(`Not a template folder: ${folder}`);
  return path.join(dir, folder);
};

// A template's files that can be edited: its .json and .md files, template.json first.
export function templateFiles(folder, { dir = templatesDir(), fs = nodeFs } = {}) {
  const full = folderOf(dir, folder);
  const names = fs.readdirSync(full).filter((n) => EDITABLE_FILE.test(n) && fs.statSync(path.join(full, n)).isFile());
  names.sort((a, b) => (a === "template.json" ? -1 : b === "template.json" ? 1 : a.localeCompare(b)));
  return names.map((name) => ({ name, text: fs.readFileSync(path.join(full, name), "utf8") }));
}

// Saves one file. expected: the text it had when it was opened, so a change made elsewhere
// meanwhile isn't overwritten. template.json is checked first: a broken one is never saved.
export function saveTemplateFile(folder, file, text, expected, { dir = templatesDir(), fs = nodeFs } = {}) {
  const full = folderOf(dir, folder);
  if (!EDITABLE_FILE.test(file ?? "")) return { ok: false, errors: [`Only .md and .json files can be edited here: ${file}`] };
  const target = path.join(full, file);
  const now = fs.existsSync(target) ? fs.readFileSync(target, "utf8") : null;
  if (expected != null && now !== expected) return { ok: false, errors: [`${file} changed on disk since you opened it. Revert to load it again.`] };
  if (file === "template.json") {
    let t;
    try { t = JSON.parse(text); } catch (e) { return { ok: false, errors: [`template.json isn't valid JSON: ${e.message}`] }; }
    const problems = checkTemplate(t, fs.readdirSync(full));
    if (problems.length) return { ok: false, errors: problems };
  }
  fs.writeFileSync(target, text);
  return { ok: true, errors: [] };
}

// A new template, copied from another one, with its own name. Returns its folder.
export function copyTemplate(from, name, { dir = templatesDir(), fs = nodeFs } = {}) {
  const clean = String(name ?? "").trim();
  if (!clean || clean.length > 60) return { ok: false, errors: ["Give the new template a name."] };
  const folder = clean.replace(/[:/\\]/g, "-").replace(/^\.+/, "");
  const to = path.join(dir, folder);
  if (fs.existsSync(to)) return { ok: false, errors: [`There's already a template folder called ${folder}.`] };
  const src = folderOf(dir, from);
  const t = JSON.parse(fs.readFileSync(path.join(src, "template.json"), "utf8"));
  fs.cpSync(src, to, { recursive: true });
  fs.writeFileSync(path.join(to, "template.json"), JSON.stringify({ ...t, name: clean }, null, 2) + "\n");
  return { ok: true, errors: [], folder };
}
