// Finding text the way a browser does: every place it appears, ignoring case. No Herdr imports, so
// Node can test it.

// Where the query is found in the text, as UTF-16 offsets: [{ start, end }].
export function matches(text, query, limit = 10000) {
  if (!query) return [];
  const out = [], re = new RegExp(query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "gi");
  for (let m; (m = re.exec(text)) && out.length < limit;) out.push({ start: m.index, end: m.index + m[0].length });
  return out;
}

// The match to show first: the first one at or after the offset, or the first of all.
export const nearest = (hits, offset) => Math.max(0, hits.findIndex(h => h.start >= offset));

// Moves through the matches, going round at either end.
export const step = (at, by, count) => count ? (at + by + count) % count : 0;

// "3 of 12", or "No results".
export const countText = (at, count, query) => !query ? "" : count ? `${at + 1} of ${count}` : "No results";

// Splits text around each place the query is found, for highlighting: [{ text, hit }].
export function marks(text, query) {
  const out = [];
  let from = 0;
  for (const { start, end } of matches(text, query, 200)) {
    if (start > from) out.push({ text: text.slice(from, start), hit: false });
    out.push({ text: text.slice(start, end), hit: true });
    from = end;
  }
  if (from < text.length || !out.length) out.push({ text: text.slice(from), hit: false });
  return out;
}

// Where each line starts in the text.
export function lineStarts(text) {
  const starts = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) starts.push(i + 1);
  return starts;
}

// The line an offset falls on.
export function lineAt(starts, offset) {
  let lo = 0, hi = starts.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (starts[mid] <= offset) lo = mid; else hi = mid - 1; }
  return lo;
}

// One line cut into pieces that wrap like words: [{ text, hit, current }]. Spaces become non-breaking,
// so indents keep their width; a tab is four.
export function pieces(line, from, hits, current) {
  const out = [], show = s => s.replace(/\t/g, "    ").replace(/ /g, " ");
  const words = s => (s.match(/\S+\s*|\s+/g) ?? []).forEach(w => out.push({ text: show(w), hit: false, current: false }));
  let at = 0;
  for (const h of hits) {
    const start = Math.max(0, h.start - from), end = Math.min(line.length, h.end - from);
    if (end <= 0 || start >= line.length) continue;
    words(line.slice(at, start));
    out.push({ text: show(line.slice(start, end)), hit: true, current: h === current });
    at = end;
  }
  words(line.slice(at));
  return out;
}

// The text with every match replaced.
export function replaceAll(text, hits, replacement) {
  let out = "", at = 0;
  for (const h of hits) { out += text.slice(at, h.start) + replacement; at = h.end; }
  return out + text.slice(at);
}
