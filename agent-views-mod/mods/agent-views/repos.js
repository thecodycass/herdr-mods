// repos.json: the repos Herdr mods know about, by hand or added when an agent starts in a new one.
// Everything here is pure or takes its `exec`, so tests can fake git and the machines.

// The owner/name of a GitHub remote, or null for any other remote.
export function githubName(remote) {
  const m = String(remote ?? "").trim().match(/^(?:https?:\/\/(?:[^@/]+@)?github\.com\/|git@github\.com:|ssh:\/\/git@github\.com(?::\d+)?\/)([^/\s]+)\/([^/\s]+?)(?:\.git)?\/?$/i);
  return m ? `${m[1]}/${m[2]}` : null;
}

const norm = (p) => String(p ?? "").replace(/\/+$/, "") || "/";
const within = (folder, root) => { const f = norm(folder), r = norm(root); return f === r || f.startsWith(r === "/" ? "/" : r + "/"); };
const sameMachine = (a, b) => (a ?? null) === (b ?? null);

// True when the folder is already in a listed repo on that machine, so no git is needed.
export function isListed(file, machine, folder) {
  return (file?.repos ?? []).some((r) => (r.locations ?? []).some((l) => sameMachine(l.machine, machine) && within(folder, l.path)));
}

// The git root and origin of a folder on a machine (null = this Mac), or null if it isn't a git repo.
export async function findRepo(exec, folder, machine) {
  const opts = { on: machine ?? null, timeout: 15000 };
  let top;
  try { top = await exec("git", ["-C", folder, "rev-parse", "--show-toplevel"], opts); } catch { return null; }
  const root = top?.code === 0 ? top.stdout.trim() : "";
  if (!root) return null;
  let origin = null;
  try {
    const o = await exec("git", ["-C", root, "remote", "get-url", "origin"], opts);
    if (o?.code === 0 && o.stdout.trim()) origin = o.stdout.trim();
  } catch {}
  return { root, origin };
}

// Adds a found repo to the file. Returns the new file, or null when nothing changes.
// Never changes what's there: it only adds a location to a listed repo, or adds a repo.
export function mergeRepo(file, { machine = null, root, github = null }, today) {
  const repos = file.repos ?? [];
  const here = { machine: machine ?? null, path: norm(root) };
  if (repos.some((r) => (r.locations ?? []).some((l) => sameMachine(l.machine, here.machine) && norm(l.path) === here.path))) return null;
  // The same GitHub repo listed from another machine: add this place to it.
  const i = github ? repos.findIndex((r) => r.github && r.github.toLowerCase() === github.toLowerCase()) : -1;
  if (i >= 0) {
    const r = repos[i];
    return { ...file, repos: repos.map((x, j) => (j === i ? { ...r, locations: [...(r.locations ?? []), here] } : x)) };
  }
  const base = here.path.split("/").filter(Boolean).pop() ?? "repo";
  let name = base;
  if (repos.some((r) => r.name === name)) name = `${base} (${machine ?? "mac"})`;
  for (let n = 2; repos.some((r) => r.name === name); n++) name = `${base} (${machine ?? "mac"} ${n})`;
  return { ...file, repos: [...repos, { name, github, locations: [here], added: today, source: "auto" }] };
}

// Writes the file the way it's laid out by hand: two-space indents, one line per field,
// each location on one line. Fields it doesn't know are kept, in their order.
const inline = (v) => (v && typeof v === "object" && !Array.isArray(v)
  ? `{ ${Object.entries(v).map(([k, x]) => `${JSON.stringify(k)}: ${inline(x)}`).join(", ")} }`
  : Array.isArray(v) ? `[${v.map(inline).join(", ")}]` : JSON.stringify(v));
const indent = (text, by) => text.split("\n").join("\n" + by);

function repoText(r) {
  const fields = Object.entries(r).map(([k, v]) => {
    if (k === "locations" && Array.isArray(v)) {
      const one = v.length <= 1 ? `[${v.map(inline).join("")}]` : `[\n${v.map((l) => `        ${inline(l)}`).join(",\n")}\n      ]`;
      return `      ${JSON.stringify(k)}: ${one}`;
    }
    return `      ${JSON.stringify(k)}: ${v && typeof v === "object" ? indent(JSON.stringify(v, null, 2), "      ") : JSON.stringify(v)}`;
  });
  return `    {\n${fields.join(",\n")}\n    }`;
}

export function formatRepos(file) {
  const fields = Object.entries(file).map(([k, v]) => (k === "repos" && Array.isArray(v)
    ? `  "repos": [\n${v.map(repoText).join(",\n")}\n  ]`
    : `  ${JSON.stringify(k)}: ${indent(JSON.stringify(v, null, 2), "  ")}`));
  return `{\n${fields.join(",\n")}\n}\n`;
}

// Today's date as the file writes it.
export const today = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

// One pass over the agents: for each agent folder not yet listed (and not already tried),
// find its repo and add it. io: { exec, read() -> text|null, write(text, expected) }.
// tried: a Set of "machine|folder" kept between passes. Returns the names added or extended.
export async function addAgentRepos(agents, io, tried, date = today()) {
  const changed = [];
  for (const a of agents) {
    if (!a.cwd) continue;
    const key = `${a.machine ?? ""}|${norm(a.cwd)}`;
    if (tried.has(key)) continue;
    const text = await io.read();
    let file;
    try { file = text ? JSON.parse(text) : null; } catch { return changed; }   // a broken file is the person's to fix
    if (!file || !Array.isArray(file.repos)) return changed;
    if (isListed(file, a.machine, a.cwd)) { tried.add(key); continue; }
    const found = await findRepo(io.exec, a.cwd, a.machine);
    tried.add(key);
    if (!found) continue;   // not a git repo
    const next = mergeRepo(file, { machine: a.machine, root: found.root, github: githubName(found.origin) }, date);
    if (!next) continue;
    try { await io.write(formatRepos(next), text); }   // only if nobody changed the file meanwhile
    catch (e) { tried.delete(key); throw e; }         // then try again on the next pass
    const r = next.repos.find((x) => x.locations.some((l) => sameMachine(l.machine, a.machine) && l.path === norm(found.root)));
    changed.push(r?.name ?? found.root);
  }
  return changed;
}
