// Files can't have / or : in their names, and a leading dot would hide them.
const clean = title => title.replace(/[/:\\\n]/g, "-").replace(/^[.\s]+/, "").trim().slice(0, 100) || "Untitled";

export function freeName(title, taken) {
  const used = new Set(taken.map(name => name.toLowerCase())), name = clean(title);
  let free = name;
  for (let i = 2; used.has(free.toLowerCase()); i++) free = `${name} ${i}`;
  return free;
}

// The part that differs between two texts: replace start to end with `text`.
export function difference(old, next) {
  let start = 0, kept = 0;
  while (start < Math.min(old.length, next.length) && old[start] === next[start]) start++;
  while (kept < Math.min(old.length, next.length) - start && old[old.length - 1 - kept] === next[next.length - 1 - kept]) kept++;
  // Don't cut an emoji in half.
  if (/[\uD800-\uDBFF]/.test(old[start - 1] ?? "")) start--;
  if (kept && /[\uDC00-\uDFFF]/.test(old[old.length - kept])) kept--;
  return { start, end: old.length - kept, text: next.slice(start, next.length - kept) };
}

// The note on screen. Agents can change its file at any time, so saving combines both sides.
export class Note {
  constructor(files, name = null, text = "") {
    this.files = files;
    this.name = name;
    this.saved = text;
  }

  async create(title, text) {
    const name = freeName(title, await this.files.names());
    await this.files.write(name, text, null);
    this.name = name;
    this.saved = text;
  }

  async rename(title, editor) {
    if (!title.trim() || title === this.name) return;
    if (!this.name) return this.create(title, editor.value());
    const name = freeName(title, (await this.files.names()).filter(other => other !== this.name));
    if (name !== this.name) await this.files.move(this.name, name);
    this.name = name;
  }

  async sync(editor) {
    const mine = editor.value();
    if (!this.name) return mine.trim() ? this.create("Untitled", mine) : undefined;
    const disk = await this.files.read(this.name);
    let text = mine;
    if (disk === null && mine === this.saved) {
      // Deleted or renamed outside the panel.
      this.name = null;
      text = "";
    } else if (disk !== null && disk !== this.saved && disk !== mine) {
      if (mine === this.saved) text = disk;
      else if (disk.startsWith(this.saved)) text = mine + disk.slice(this.saved.length);
      else return this.create(this.name, mine);
    }
    if (this.name && text !== disk) await this.files.write(this.name, text, disk);
    if (text !== mine) {
      if (editor.value() !== mine) {
        // Typed during the save: combine again, starting from what was on screen.
        this.saved = mine;
        return this.sync(editor);
      }
      editor.set_value(text);
    }
    this.saved = text;
  }
}

// Every word has to be in the note. Notes with all of them in the name come first.
export function search(notes, query) {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  const has = text => words.every(word => text.toLowerCase().includes(word));
  const named = notes.filter(note => has(note.name));
  return [...named, ...notes.filter(note => !named.includes(note) && has(`${note.name}\n${note.text}`))];
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

// Jan 2, 2026 2:40pm
export function formatDate(date) {
  const hours = date.getHours(), minutes = String(date.getMinutes()).padStart(2, "0");
  return `${MONTHS[date.getMonth()]} ${date.getDate()}, ${date.getFullYear()} ${hours % 12 || 12}:${minutes}${hours < 12 ? "am" : "pm"}`;
}
