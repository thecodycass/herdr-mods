export const MAX_BYTES = 400000;

export function tooLarge(text) {
  if (text.length > MAX_BYTES) return true;
  if (text.length * 3 <= MAX_BYTES) return false;
  let bytes = 0;
  for (const ch of text) {
    const c = ch.codePointAt(0);
    bytes += c < 0x80 ? 1 : c < 0x800 ? 2 : c < 0x10000 ? 3 : 4;
  }
  return bytes > MAX_BYTES;
}

export class Changed extends Error {
  constructor(text) {
    super("The file changed on disk");
    this.text = text;
  }
}

export async function saveText({ path, on, base, text }, { readTextFile, writeTextFile, hc, exec }) {
  if (!on) {
    try { await writeTextFile(path, text, base); }
    catch (error) {
      const now = await readTextFile(path);
      if (now !== base) throw new Changed(now);
      throw error;
    }
    return;
  }
  const before = await readTextFile(path, { on });
  if (before !== base) throw new Changed(before);
  // Keep the = form: as a separate argument, text starting with --- is read as an option and refused.
  const result = base
    ? await hc(["file", "edit", `--on=${on}`, `--old=${base}`, `--new=${text}`, path])
    : await exec("sh", ["-c", '[ ! -s "$1" ] && printf %s "$2" > "$1"', "save", path, text], { on });
  const after = await readTextFile(path, { on });
  if (after === text) return;
  if (after !== base) throw new Changed(after);
  throw new Error(result.stderr.trim() || "The file could not be written");
}

const PREFIX = "unsaved:";

export class Drafts {
  constructor(storage) {
    this.storage = storage;
    this.keys = new Set();
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key?.startsWith(PREFIX)) this.keys.add(key);
    }
  }

  key({ path, on }) { return PREFIX + JSON.stringify([on ?? null, path]); }
  has(file) { return this.keys.has(this.key(file)); }

  get(file) {
    try { return this.has(file) ? JSON.parse(this.storage.getItem(this.key(file))) : null; }
    catch { return null; }
  }

  set(file, base, text) {
    this.storage.setItem(this.key(file), JSON.stringify({ base, text }));
    this.keys.add(this.key(file));
  }

  remove(file) {
    if (!this.has(file)) return;
    this.storage.removeItem(this.key(file));
    this.keys.delete(this.key(file));
  }
}
