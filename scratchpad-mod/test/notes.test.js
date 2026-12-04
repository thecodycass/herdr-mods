import { test } from "node:test";
import assert from "node:assert/strict";
import { Note, difference, formatDate, search } from "../mods/scratchpad/notes.js";

function folder(contents = {}) {
  const notes = new Map(Object.entries(contents));
  return {
    notes,
    names: async () => [...notes.keys()],
    read: async name => notes.get(name) ?? null,
    write: async (name, text, expected) => {
      if ((notes.get(name) ?? null) !== expected) throw new Error("stale");
      notes.set(name, text);
    },
    move: async (from, to) => { notes.set(to, notes.get(from)); notes.delete(from); },
  };
}

const typed = text => ({ value: () => text, set_value: next => { text = next; } });
const all = files => Object.fromEntries(files.notes);

test("a new note is saved once there's something in it", async () => {
  const files = folder({ Untitled: "old" }), note = new Note(files);
  await note.sync(typed(""));
  assert.deepEqual(all(files), { Untitled: "old" });
  await note.sync(typed("milk"));
  assert.deepEqual(all(files), { Untitled: "old", "Untitled 2": "milk" });
});

test("naming a note renames its file, without replacing another note", async () => {
  const files = folder({ Untitled: "milk", Shopping: "eggs" });
  await new Note(files, "Untitled", "milk").rename("shopping", typed("milk"));
  assert.deepEqual(all(files), { Shopping: "eggs", "shopping 2": "milk" });
});

test("a name can't put the note in another folder", async () => {
  const files = folder();
  await new Note(files).rename("../a/b", typed("x"));
  assert.deepEqual(all(files), { "-a-b": "x" });
});

test("what an agent adds shows up in the open note", async () => {
  const files = folder({ List: "milk\neggs" }), editor = typed("milk");
  await new Note(files, "List", "milk").sync(editor);
  assert.equal(editor.value(), "milk\neggs");
});

test("an agent adding to a note while you type keeps both", async () => {
  const files = folder({ List: "milk\neggs" }), editor = typed("oat milk");
  await new Note(files, "List", "milk").sync(editor);
  assert.equal(editor.value(), "oat milk\neggs");
  assert.deepEqual(all(files), { List: "oat milk\neggs" });
});

test("typing while an agent's change loads keeps both", async () => {
  const files = folder({ List: "milk\neggs" }), editor = typed("milk");
  const read = files.read;
  files.read = async name => { const text = await read(name); if (editor.value() === "milk") editor.set_value("oat milk"); return text; };
  await new Note(files, "List", "milk").sync(editor);
  assert.equal(editor.value(), "oat milk\neggs");
  assert.deepEqual(all(files), { List: "oat milk\neggs" });
});

test("when both sides rewrite a note, yours is saved as another note", async () => {
  const files = folder({ List: "theirs" });
  await new Note(files, "List", "old").sync(typed("mine"));
  assert.deepEqual(all(files), { List: "theirs", "List 2": "mine" });
});

test("search finds words in names and text, names first", () => {
  const notes = [{ name: "Ideas", text: "launch party" }, { name: "Launch", text: "dates" }, { name: "Shopping", text: "milk" }];
  assert.deepEqual(search(notes, "launch").map(note => note.name), ["Launch", "Ideas"]);
  assert.deepEqual(search(notes, "PARTY ideas").map(note => note.name), ["Ideas"]);
});

test("dates read like Jan 2, 2026 2:40pm", () => {
  assert.equal(formatDate(new Date(2026, 0, 2, 14, 40)), "Jan 2, 2026 2:40pm");
  assert.equal(formatDate(new Date(2026, 11, 31, 0, 5)), "Dec 31, 2026 12:05am");
  assert.equal(formatDate(new Date(2026, 4, 9, 12, 0)), "May 9, 2026 12:00pm");
});

test("an agent's change only replaces the part that changed", () => {
  for (const [old, next, changed] of [["milk", "milk\neggs", "\neggs"], ["a b c", "a x c", "x"], ["aa", "a", ""], ["hi 😀", "hi 😁", "😁"]]) {
    const { start, end, text } = difference(old, next);
    assert.equal(old.slice(0, start) + text + old.slice(end), next);
    assert.equal(text, changed);
  }
});
