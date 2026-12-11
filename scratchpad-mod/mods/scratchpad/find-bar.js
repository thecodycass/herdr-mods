// The find bar: Ctrl-F or Cmd-F opens it, Enter and Shift-Enter go through the matches, Escape closes it.
// While it's open the view can show its text through renderText, with every match highlighted and the
// current one scrolled to (Herdr's editor only shows a selection while it has the keyboard).
//   new FindBar({
//     text: () => string,                  what to search
//     from: () => offset,                  where to start (the cursor)
//     closed: (cx, hit) => void,           the bar closed; hit is the current match, if any
//     show: (hit, cx) => void,             optional: a match became current
//     replace: (start, end, text, cx) => void,   optional: offers Replace and Replace all
//   })
import { div } from "gpui-kit";
import { h_flex, v_flex, Input, InputState, ScrollHandle } from "gpui-base";
import { countText, lineAt, lineStarts, matches, nearest, pieces, replaceAll, step } from "./find.js";

const LINES = 2000;   // drawn at most, around the current match

export class FindBar {
  constructor(view) {
    this.view = view; this.open = false; this.hits = []; this.at = 0;
    this.input = InputState.new({ placeholder: "Find" });
    this.input.on("change", (_e, cx) => this.refresh(cx, true));
    this.input.on("submit", (e, cx) => this.go(e.shift ? -1 : 1, cx));
    if (view.replace) {
      this.with = InputState.new({ placeholder: "Replace with" });
      this.with.on("submit", (e, cx) => e.shift ? this.replaceAll(cx) : this.replaceOne(cx));
    }
    this.scroll = ScrollHandle.new();
  }

  // "find" opens the bar; "find:<words>" opens it finding those words (from the shell: herdr-app do <mod>.find:<words>).
  // "find-next" and "find-previous" move through the matches, as Enter and Shift-Enter do.
  command(c, cx) {
    if (c === "find-next" || c === "find-previous") { this.go(c === "find-next" ? 1 : -1, cx); return true; }
    if (c !== "find" && !c.startsWith("find:")) return false;
    if (c.startsWith("find:")) this.input.set_value(c.slice(5));
    this.show(cx);
    if (c.startsWith("find:")) this.refresh(cx, true);
    return true;
  }

  query() { return this.open ? this.input.value() : ""; }

  show(cx) {
    const again = this.open;
    this.open = true;
    this.input.focus();
    if (again) this.input.set_selected_range({ start: 0, end: this.input.value().length });
    else this.refresh(cx, true);
    cx.notify();
  }

  close(cx) {
    if (!this.open) return;
    const hit = this.hits[this.at];
    this.open = false; this.hits = [];
    this.view.closed?.(cx, hit);
    cx.notify();
  }

  // Call from render: when the text changes (another file, an edit), the matches follow it.
  sync(cx) {
    if (this.open && !this.pending && this.view.text() !== this.source) {
      this.pending = true;
      cx.timer.after(0, cx => { this.pending = false; this.refresh(cx, false, false); });
    }
  }

  // Finds again, after typing (from where you are) or because the text changed (keeping the place).
  refresh(cx, typed = false, move = true, after = null) {
    const before = this.hits[this.at];
    this.source = this.view.text();
    this.hits = matches(this.source, this.input.value());
    const from = after ?? (typed ? this.view.from?.() ?? 0 : before?.start ?? 0);
    this.at = this.hits.length ? nearest(this.hits, from) : 0;
    if (move) this.reveal(cx);
    cx.notify();
  }

  reveal(cx) {
    const hit = this.hits[this.at];
    if (!hit) return;
    this.wanted = true;   // renderText scrolls to it
    this.view.show?.(hit, cx);
  }

  go(by, cx) {
    if (this.view.text() !== this.source) this.refresh(cx, false, false);   // edited since: find again, keeping the place
    if (!this.hits.length) return;
    this.at = step(this.at, by, this.hits.length);
    this.reveal(cx);
    cx.notify();
  }

  replaceOne(cx) {
    if (this.view.text() !== this.source) this.refresh(cx, false, false);
    const hit = this.hits[this.at], text = this.with.value();
    if (!hit) return;
    this.view.replace(hit.start, hit.end, text, cx);
    // On to the next match after what was put in, so replacing "a" with "aa" doesn't go round forever.
    this.refresh(cx, false, true, hit.start + text.length);
  }

  replaceAll(cx) {
    if (this.view.text() !== this.source) this.refresh(cx, false, false);
    if (!this.hits.length) return;
    const text = this.view.text();
    this.view.replace(0, text.length, replaceAll(text, this.hits, this.with.value()), cx);
    this.refresh(cx, false, false);
  }

  render(t, id) {
    const button = (key, label, tip, act, wide) => div().id(`${id}-${key}`).flex_none().when(!wide, el => el.w(22)).when(Boolean(wide), el => el.px(8)).h(22).flex().items_center().justify_center().rounded(5)
      .text_size(wide ? 12 : 13).cursor_pointer().text_color(t.muted).hover(s => s.bg(t.hover).text_color(t.foreground)).tooltip(tip)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation()).on_click((_e, cx) => act(cx)).child(label);
    const box = (state, color) => div().flex_1().min_w(0).h(26).px(8).flex().items_center().rounded(6).border_1().border_color(color).bg(t.background)
      .child(Input.new(state).h_full().text_size(12).text_color(t.foreground));
    const value = this.input.value(), none = value && !this.hits.length;
    return v_flex().id(id).flex_none().px(10).py(5).gap(5).border_b(1).border_color(t.border).bg(t.raised)
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_key_down((e, cx) => { if (e.key === "escape") { this.close(cx); cx.stop_propagation(); } })
      .child(h_flex().gap(4).items_center()
        .child(box(this.input, none ? t.blocked : t.accent))
        .child(div().flex_none().min_w(64).px(4).text_right().text_size(11).text_color(none ? t.blocked : t.dim).child(countText(this.at, this.hits.length, value)))
        .child(button("prev", "↑", "Previous (Shift-Enter)", cx => this.go(-1, cx)))
        .child(button("next", "↓", "Next (Enter)", cx => this.go(1, cx)))
        .child(button("close", "×", "Close (Escape)", cx => this.close(cx))))
      .when(Boolean(this.with), el => el.child(h_flex().gap(4).items_center()
        .child(box(this.with, t.border))
        .child(button("replace", "Replace", "Replace this one and go to the next (Enter)", cx => this.replaceOne(cx), true))
        .child(button("replace-all", "All", "Replace every match (Shift-Enter)", cx => this.replaceAll(cx), true))));
  }

  // The text, every match highlighted and the current one brighter. Clicking a line closes the bar
  // with the cursor there.
  renderText(t, id, font, onLine) {
    const text = this.source ?? "", starts = this.starts?.text === text ? this.starts.list : (this.starts = { text, list: lineStarts(text) }).list;
    const current = this.hits[this.at], focus = current ? lineAt(starts, current.start) : 0;
    const first = Math.max(0, Math.min(focus - LINES / 2, starts.length - LINES)), last = Math.min(starts.length, first + LINES);
    const width = String(starts.length).length * font.font_size * 0.64 + 4;
    const rows = [], hits = this.hits;
    let h = 0;
    for (let i = first; i < last; i++) {
      const start = starts[i], end = i + 1 < starts.length ? starts[i + 1] - 1 : text.length, line = text.slice(start, end), mine = [];
      while (h < hits.length && hits[h].end <= start) h++;
      for (let k = h; k < hits.length && hits[k].start < end; k++) mine.push(hits[k]);
      rows.push(h_flex().id(`${id}-${i}`).w_full().items_start().gap(10).px(6).rounded(4).cursor_text()
        .when(mine.includes(current), el => el.bg(t.hover)).on_click((_e, cx) => onLine?.(start, cx))
        .child(div().flex_none().w(width).text_right().text_color(t.dim).child(String(i + 1)))
        .child(h_flex().flex_1().min_w(0).flex_wrap().children(pieces(line, start, mine, current).map(p => p.hit
          ? div().flex_none().rounded(2).bg(p.current ? t.accent + "b0" : t.accent + "48").text_color(t.foreground).child(p.text)
          : div().flex_none().child(p.text)))));
    }
    if (this.wanted && current) { this.wanted = false; this.scroll.scroll_to_item(focus - first); }
    return v_flex().id(id).flex_1().min_h(0).py(6).px(4).overflow_y_scrollbar().track_scroll(this.scroll)
      .font_family(font.font_family).text_size(font.font_size).children(rows);
  }
}

// Ctrl-F and Cmd-F, as a panel's on_key_down sees them.
export const isFind = e => e.keystroke === "ctrl-f" || e.keystroke === "cmd-f";
