// Past meetings, for the Transcripts menu: the folders in the Meetings folder, newest first, and
// the Markdown files in one of them.
import nodeFs from "node:fs";
import path from "node:path";

const FOLDER = /^(\d{4})-(\d{2})-(\d{2}) (\d{2})-(\d{2}) (.+?)(?: \((\d+)\))?$/;
// Shown in this order; any other .md file after them.
const ORDER = ["transcript.md", "summary.md", "action-items.md", "cost.md"];

export function listMeetings(root, { fs = nodeFs } = {}) {
  let names;
  try { names = fs.readdirSync(root); } catch { return []; }
  return names
    .map((folder) => ({ folder, m: folder.match(FOLDER) }))
    .filter(({ folder, m }) => m && fs.statSync(path.join(root, folder)).isDirectory())
    .map(({ folder, m }) => {
      const files = fs.readdirSync(path.join(root, folder)).filter((f) => f.endsWith(".md"));
      return { folder, template: m[6], date: `${m[1]}-${m[2]}-${m[3]}`, time: `${m[4]}:${m[5]}`, files: sortFiles(files) };
    })
    .sort((a, b) => (b.date + b.time + b.folder).localeCompare(a.date + a.time + a.folder));
}

const sortFiles = (files) => [...files].sort((a, b) => {
  const [x, y] = [ORDER.indexOf(a), ORDER.indexOf(b)].map((i) => (i < 0 ? ORDER.length : i));
  return x - y || a.localeCompare(b);
});

// One meeting's Markdown files, transcript first. Only a folder straight inside the Meetings folder.
export function readMeeting(root, folder, { fs = nodeFs } = {}) {
  if (typeof folder !== "string" || !FOLDER.test(folder) || /[/\\]/.test(folder)) throw new Error(`Not a meeting folder: ${folder}`);
  const dir = path.join(root, folder);
  const files = sortFiles(fs.readdirSync(dir).filter((f) => f.endsWith(".md")));
  return { folder, path: dir, files: files.map((name) => ({ name, text: fs.readFileSync(path.join(dir, name), "utf8") })) };
}
