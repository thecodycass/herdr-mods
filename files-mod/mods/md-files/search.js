// Searching the panel's folder for files by name and by what's in them. No Herdr imports, so Node can test it.

export const NAMES = 100, LINES = 200;

// One sh script for every machine: file names, a \1, then the lines that match. In a git repo it uses
// git, which skips ignored files; elsewhere find and grep, skipping .git and node_modules.
//   sh -c SCRIPT files <folder> <text>
export const SCRIPT = `cd "$1" || exit 1
if git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
  git ls-files -co --exclude-standard -z -- . | head -c 2000000
  printf '\\1'
  git grep -I -n -i -F -z --untracked --exclude-standard -m 20 -e "$2" -- . 2>/dev/null | head -c 400000
else
  find . \\( -name .git -o -name node_modules \\) -prune -o -type f -print0 2>/dev/null | head -c 2000000
  printf '\\1'
  grep -rIinF --null -m 20 --exclude-dir=.git --exclude-dir=node_modules -e "$2" . 2>/dev/null | head -c 400000
fi
exit 0`;

const tidy = path => path.replace(/^\.\//, "");

// What the script printed, as { names: [path], lines: [{ path, line, text }] }, for this text.
export function parse(stdout, query) {
  const cut = stdout.indexOf("\x01");
  const files = (cut < 0 ? stdout : stdout.slice(0, cut)).split("\0").filter(Boolean).map(tidy);
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const named = files.filter(path => words.length && words.every(w => path.toLowerCase().includes(w)));
  // Files whose own name matches come before those matched only by a folder above them.
  const own = path => words.every(w => path.split("/").pop().toLowerCase().includes(w));
  named.sort((a, b) => Number(own(b)) - Number(own(a)) || a.length - b.length || a.localeCompare(b));
  const lines = [];
  if (cut >= 0) for (const row of stdout.slice(cut + 1).split("\n")) {
    const at = row.indexOf("\0");
    if (at < 0) continue;
    // git grep -z writes path\0line\0text; grep --null writes path\0line:text.
    const m = row.slice(at + 1).match(/^(\d+)[\0:](.*)$/s);
    if (m) lines.push({ path: tidy(row.slice(0, at)), line: Number(m[1]), text: m[2].trim().slice(0, 300) });
    if (lines.length >= LINES) break;
  }
  return { names: named.slice(0, NAMES), more: named.length > NAMES, lines, full: lines.length >= LINES };
}

// The lines, one group per file, in the order the files came.
export function byFile(lines) {
  const groups = new Map();
  for (const l of lines) { if (!groups.has(l.path)) groups.set(l.path, []); groups.get(l.path).push(l); }
  return [...groups].map(([path, lines]) => ({ path, lines }));
}
