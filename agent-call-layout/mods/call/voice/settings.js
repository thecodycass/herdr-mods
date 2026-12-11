// Agent Call's settings: the defaults in config.json (shipped with the mod), with the person's
// changes from ~/Documents/Meetings/settings.json on top. Updating the mod never touches theirs.
import nodeFs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));

// Where meetings, templates and settings live. MEETINGS_HOME moves it (the tests use it).
export const meetingsHome = (env = process.env) => env.MEETINGS_HOME ?? path.join(env.HOME ?? os.homedir(), "Documents", "Meetings");
export const configPath = (env = process.env) => env.AGENT_CALL_CONFIG ?? path.join(HERE, "config.json");
export const settingsPath = (env = process.env) => path.join(meetingsHome(env), "settings.json");

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
export function merge(base, over) {
  if (!isObj(base) || !isObj(over)) return over === undefined ? base : over;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = merge(base[k], v);
  return out;
}

// What the Settings window may change, and how to check each value.
const num = (min, max) => (v) => typeof v === "number" && Number.isFinite(v) && v >= min && v <= max;
const bool = (v) => typeof v === "boolean";
const text = (v) => typeof v === "string" && v.trim().length > 0 && v.length < 200;
export const EDITABLE = {
  "meetings.max_minutes": num(1, 240),
  "meetings.warn_minutes": num(0, 240),
  "meetings.cost_cap": num(0, 1000),
  "meetings.max_replies": num(1, 1000),
  "meetings.replies_per_message": num(1, 50),
  "meetings.record": bool,
  "meetings.write_up": bool,
  "grok.voice": text,
  "grok.duplex": bool,
  "grok.chat_model": text,
};
// Each LLM's model and effort are editable too: "llms.<id>.model", "llms.<id>.effort".
const llmField = (key) => /^llms\.[a-z0-9_-]+\.(model|effort)$/.test(key);

const get = (o, key) => key.split(".").reduce((x, k) => (x == null ? undefined : x[k]), o);
const set = (o, key, v) => { const ks = key.split("."); let x = o; for (const k of ks.slice(0, -1)) x = x[k] = isObj(x[k]) ? x[k] : {}; x[ks.at(-1)] = v; };

// Checks a change before it's saved. Returns a list of problems, empty when it's fine.
export function validate(changes, merged) {
  const errors = [];
  for (const [key, v] of Object.entries(changes)) {
    if (llmField(key)) {
      const id = key.split(".")[1];
      if (!merged.llms?.[id]) errors.push(`${key}: no LLM called ${id}`);
      else if (key.endsWith(".model") ? !text(v) : !(v === null || text(v))) errors.push(`${key}: not a valid value`);
      continue;
    }
    if (!EDITABLE[key]) { errors.push(`${key}: can't be changed here`); continue; }
    if (!EDITABLE[key](v)) errors.push(`${key}: not a valid value`);
  }
  const next = { ...merged, meetings: { ...merged.meetings } };
  for (const [k, v] of Object.entries(changes)) if (k.startsWith("meetings.")) next.meetings[k.slice(9)] = v;
  if (next.meetings.warn_minutes >= next.meetings.max_minutes) errors.push("The warning has to come before the end.");
  return errors;
}

function readJson(file, fs) {
  try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch (e) { return e.code === "ENOENT" ? {} : { __error: `${file}: ${e.message}` }; }
}

// The settings in effect. A broken settings.json is reported and left alone; the defaults are used.
export function loadSettings({ env = process.env, fs = nodeFs } = {}) {
  const defaults = readJson(configPath(env), fs);
  const mine = readJson(settingsPath(env), fs);
  const error = mine.__error ?? null;
  const merged = merge(defaults, error ? {} : mine);
  return { settings: merged, defaults, mine: error ? {} : mine, error };
}

// Saves changes ({ "meetings.max_minutes": 15, ... }) into settings.json, keeping anything else in it.
// A value equal to the default is removed from the file, so later default changes reach it.
export function saveSettings(changes, { env = process.env, fs = nodeFs } = {}) {
  const { settings, defaults, mine, error } = loadSettings({ env, fs });
  if (error) return { ok: false, errors: [`settings.json can't be read, so it wasn't changed: ${error}`] };
  const errors = validate(changes, settings);
  if (errors.length) return { ok: false, errors };
  const next = structuredClone(mine);
  for (const [key, v] of Object.entries(changes)) {
    if (JSON.stringify(get(defaults, key)) === JSON.stringify(v)) {
      const ks = key.split("."); const parent = get(next, ks.slice(0, -1).join("."));
      if (isObj(parent)) delete parent[ks.at(-1)];
    } else set(next, key, v);
  }
  const prune = (o) => { for (const [k, v] of Object.entries(o)) if (isObj(v)) { prune(v); if (!Object.keys(v).length) delete o[k]; } return o; };
  fs.mkdirSync(meetingsHome(env), { recursive: true });
  fs.writeFileSync(settingsPath(env), JSON.stringify(prune(next), null, 2) + "\n");
  return { ok: true, errors: [] };
}
