// Text selected in a terminal, turned into a new note.

// Which selection is showing, so the button knows when it changed.
export function selectionKey(focused) {
  const s = focused?.selection;
  if (!focused?.terminal || !s) return null;
  // One cell is a click, not a selection.
  if (s.start.row === s.end.row && s.start.col === s.end.col) return null;
  return `${focused.terminal}:${s.start.row},${s.start.col}-${s.end.row},${s.end.col}`;
}

const item = /^( *)([-*+•]|\d+[.)]) +/;
const spaces = line => line.match(/^ */)[0].length;

// Drops the indent every line shares and the spaces at the ends of lines.
export function tidy(text) {
  const lines = text.replace(/\r\n?/g, "\n").split("\n")
    // Agents mark the start of a reply with a dot, such as Claude Code's ⏺. Spaces keep the indent lined up.
    .map(line => line.replace(/\s+$/, "").replace(/^( *)[⏺●◆](?= )/, "$1 "));
  while (lines.length && !lines[0]) lines.shift();
  while (lines.length && !lines[lines.length - 1]) lines.pop();
  // A selection that starts partway through a line loses that line's indent and its start.
  const cut = lines.length > 1 && spaces(lines[0]) === 0 && lines.slice(1).filter(Boolean).every(line => spaces(line) > 0);
  const indent = Math.min(...lines.slice(cut ? 1 : 0).filter(Boolean).map(spaces));
  return unwrap(lines.map((line, i) => i === 0 && cut ? line : line.slice(Number.isFinite(indent) ? indent : 0)), cut).join("\n");
}


// Agents don't fill every line to the same width, so a line this close to the widest counts as full.
const SLACK = 3;

// Terminals and agents break long lines to fit the screen. Joins a line onto the one above when
// it's the rest of the same sentence: the one above had no room for its first word, it sits where
// that text started, and it isn't a new list item, heading or code.
export function unwrap(lines, cut = false) {
  const width = Math.max(0, ...lines.slice(cut ? 1 : 0).map(line => line.length));
  const out = [];
  let start = 0, code = false, last = "";
  for (const line of lines) {
    const fence = /^ *```/.test(line);
    const word = line.trim().split(/\s/)[0] ?? "";
    const joins = !code && !fence && out.length && last.trim() && line.trim() && !/:$/.test(last)
      && !item.test(line) && !/^ *(#|```|>|\|)/.test(line) && !/^ *(```|\|)/.test(out[out.length - 1])
      && spaces(line) === start && (cut && out.length === 1 && last === lines[0] || last.length + 1 + word.length > width - SLACK);
    if (joins) out[out.length - 1] += ` ${line.trim()}`;
    else {
      out.push(line);
      const marker = line.match(item);
      start = marker ? marker[0].length : spaces(line);
    }
    if (fence) code = !code;
    last = line;
  }
  return out;
}

// The first line, without list marks or headings, cut at a word near 60 characters.
export function titleFor(text) {
  const first = text.split("\n").map(line => line.trim().replace(/^([-*+>#]+|\d+[.)])\s*/, "").replace(/:$/, "")).find(Boolean) ?? "";
  if (first.length <= 60) return first || "Untitled";
  const cut = first.slice(0, 60), space = cut.lastIndexOf(" ");
  return `${(space > 30 ? cut.slice(0, space) : cut).trim()}…`;
}

// A note the panel should open, asked for by the floating button. Old asks are ignored.
export function wanted(ask, handled, now = Date.now()) {
  return Boolean(ask?.name) && ask.at !== handled && now - ask.at < 10000;
}

// The selected text, read from the terminal's own rows rather than the clipboard, so it works the
// same for terminals on other machines (whose copy goes through their machine and arrives late).
// read(from, count): Herdr's terminalRows for the terminal. Rows the terminal wrapped are joined.
export function selectedText(read, selection) {
  if (!selection) return "";
  let [a, b] = [selection.start, selection.end];
  if (b.row < a.row || (b.row === a.row && b.col < a.col)) [a, b] = [b, a];
  const lines = [];
  let joining = false;
  for (let from = a.row; from <= b.row; from += 128) {
    const got = read(from, Math.min(128, b.row - from + 1));
    if (!got) return "";
    got.rows.forEach((row, i) => {
      const r = from + i;
      // Columns: wide characters take two, and their spacer cell isn't listed.
      let col = 0, text = "";
      for (const cell of row.cells) {
        const width = cell.wide ? 2 : 1;
        if ((r > a.row || col + width > a.col) && (r < b.row || col <= b.col)) text += cell.text || " ";
        col += width;
      }
      const wraps = row.wrapped && r < b.row;
      if (joining) lines[lines.length - 1] += wraps ? text : text.replace(/\s+$/, "");
      else lines.push(wraps ? text : text.replace(/\s+$/, ""));
      joining = wraps;
    });
  }
  return lines.join("\n");
}
