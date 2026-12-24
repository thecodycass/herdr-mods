import { div, image } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState, TextView } from "gpui-base";
import { appHome, exec, hc, readTextFile, writeTextFile, watchFolder, theme, settings, window } from "herdr";
import { splitMermaid, frontMatterAsCode, renderToFile, colorsFor } from "./mermaid.js";
import { saveText, tooLarge, Changed, MAX_BYTES } from "./save.js";

const LANG = { ts: "js", tsx: "js", mts: "js", cts: "js", jsx: "js", mjs: "js", toml: "yaml", jsonc: "json", svelte: "html", vue: "html" };
// Not under mods/: Herdr reloads every mod when a file there changes.
const DIAGRAMS = "data/md-files";
// Herdr's own interface font has no bold, so headings and bold text would look plain.
const FONT = "Helvetica Neue";
const SMALLEST = 0.6;
const PADDING = 16;

export class OpenFile {
  constructor(file, drafts, cx) {
    this.file = file;
    this.drafts = drafts;
    this.markdown = /\.(md|markdown|mdx)$/i.test(file.path);
    this.mode = "view";
    this.parts = [];
    this.reads = 0;
    this.edits = 0;
    this.watch(cx);
    this.read(cx);
    this.timer = cx.timer.every(3000, cx => {
      if (!this.watching && window()?.active !== false) this.read(cx);
    });
  }

  get dirty() { return this.text !== this.base; }
  get editable() { return !this.error && typeof this.text === "string" && (this.dirty || !this.large); }

  close() {
    this.keep();
    this.closed = true;
    this.timer.cancel();
    this.copyTimer?.cancel();
    this.pending?.cancel();
    this.editor?.release();
    this.viewer?.release();
    this.editor = this.viewer = null;
  }

  keep() {
    if (this.closed || this.base === undefined) return;
    if (this.dirty) this.drafts.set(this.file, this.base, this.text);
    else this.drafts.remove(this.file);
  }

  watch(cx) {
    if (this.file.on) return;
    this.watching = true;
    cx.spawn(async cx => {
      try {
        while (!this.closed) {
          this.pending = watchFolder(this.file.path.slice(0, this.file.path.lastIndexOf("/")) || "/");
          const paths = await this.pending;
          await cx.sleep(200);
          if (this.closed) return;
          if (paths.length) this.read(cx);
        }
      } catch { this.watching = false; }
    });
  }

  read(cx) {
    const turn = ++this.reads;
    const latest = () => !this.closed && !this.saving && turn === this.reads;
    cx.spawn(async cx => {
      let disk;
      try { disk = await readTextFile(this.file.path, { on: this.file.on }); }
      catch {
        if (!latest() || this.disk !== undefined || this.error) return;
        this.error = "Cannot preview this file (binary, too large, or unreadable)";
        return cx.notify();
      }
      if (!latest() || disk === this.disk) return;
      this.received(disk, cx);
      cx.notify();
    });
  }

  received(disk, cx) {
    const draft = this.disk === undefined ? this.drafts.get(this.file) : null;
    this.disk = disk;
    if (draft) {
      this.base = draft.base;
      this.text = draft.text;
      this.mode = "edit";
    }
    if (!this.dirty) return this.accept(disk, cx);
    this.error = null;
    if (disk === this.text) this.base = disk;
    this.conflict = disk === this.base ? null : { text: disk };
    this.keep();
    if (draft) this.edit();
  }

  accept(disk, cx) {
    this.base = this.text = disk;
    this.conflict = this.problem = null;
    this.large = disk !== null && tooLarge(disk);
    this.error = disk === null ? "This file is no longer available" : disk.includes("\0") ? "Binary file · no text preview" : null;
    if (this.error) return;
    if (this.large) this.mode = "view";
    if (this.editor) this.replace(this.editor, this.shown());
    if (this.viewer) this.replace(this.viewer, this.shown());
    else if (!this.markdown) {
      this.view();
      // The editor can't scroll to the line until it has been drawn.
      if (this.file.line) cx.timer.after(150, () => this.goTo(this.file.line));
    }
    if (this.markdown) this.prepare(cx);
  }

  shown() {
    return this.text.length > MAX_BYTES ? this.text.slice(0, MAX_BYTES) + "\n… (file truncated)" : this.text;
  }

  replace(state, text) {
    const { start, end } = state.selected_range();
    state.set_value(text);
    state.set_selected_range({ start: Math.min(start, text.length), end: Math.min(end, text.length) });
  }

  // Finding shows Markdown as text, where the matches can be selected; closing the bar formats it again.
  // Only from an event handler or a task.
  startFind() {
    if (this.error || this.text === undefined) return false;
    if (this.mode !== "edit") this.view();
    this.finding = true;
    return true;
  }

  findState() { return this.mode === "edit" && this.editor ? this.editor : this.viewer; }

  goTo(line) {
    const start = this.shown().split("\n").slice(0, line - 1).join("\n").length + (line > 1 ? 1 : 0);
    (this.mode === "edit" ? this.editor : this.viewer)?.set_selected_range({ start, end: start });
  }

  options() {
    const t = theme(), name = this.file.path.split("/").pop(), ext = name.includes(".") ? name.split(".").pop() : "txt";
    const syntax = { keyword: t.ansi5, string: t.ansi2, comment: t.dim, function: t.ansi4, type: t.ansi3, number: t.ansi1, constant: t.ansi6 };
    return this.markdown ? { language: "markdown", soft_wrap: true, syntax } : { language: LANG[ext] ?? ext, syntax };
  }

  // A file that isn't Markdown is shown read-only until Edit. Only from an event handler or a task.
  view() {
    if (this.viewer) return this.replace(this.viewer, this.shown());
    this.viewer = EditorState.new({ ...this.options(), readonly: true, value: this.shown() });
  }

  // Only from an event handler or a task: Herdr refuses to create editors while rendering.
  edit() {
    if (this.editor) return;
    const editor = this.editor = EditorState.new({ ...this.options(), value: this.text, readonly: false });
    // Keep the place the person was reading.
    if (this.viewer) editor.set_selected_range(this.viewer.selected_range());
    editor.on("change", (_e, cx) => {
      if (this.editor !== editor) return;
      const before = this.dirty, edit = ++this.edits;
      this.text = editor.value();
      cx.timer.after(500, () => { if (edit === this.edits) this.keep(); });
      if (this.dirty !== before) cx.notify();
    });
  }

  show(mode, cx) {
    this.mode = mode;
    if (mode === "edit") {
      this.edit();
      this.editor.focus();
    } else if (this.markdown) this.prepare(cx);
    else {
      this.view();
      if (this.editor) this.viewer.set_selected_range(this.editor.selected_range());
    }
    cx.notify();
  }

  save(cx) {
    if (!this.dirty || this.saving) return;
    if (this.conflict) {
      this.conflict.save = true;
      return;
    }
    const { base, text, file } = this;
    this.saving = true;
    this.problem = null;
    cx.notify();
    cx.spawn(async cx => {
      try {
        await saveText({ ...file, base, text }, { readTextFile, writeTextFile, hc, exec });
        this.base = this.disk = text;
        if (!this.closed) this.keep();
        else if (this.drafts.get(file)?.text === text) this.drafts.remove(file);
      } catch (error) {
        if (error instanceof Changed) {
          this.disk = error.text;
          this.conflict = { text: error.text, save: true };
        } else this.problem = `Not saved: ${error?.message ?? error}`;
      } finally {
        this.saving = false;
        this.reads++;
        cx.notify();
      }
    });
  }

  keepMine(cx) {
    const { text, save } = this.conflict;
    this.base = text;
    this.conflict = null;
    this.keep();
    if (save) this.save(cx);
    cx.notify();
  }

  useDisk(cx) {
    this.accept(this.conflict.text, cx);
    this.keep();
    cx.notify();
  }

  prepare(cx) {
    const before = this.parts;
    this.parts = splitMermaid(frontMatterAsCode(this.shown()));
    for (const part of this.parts) if (part.kind === "mermaid")
      part.diagram = before.find(old => old.kind === "mermaid" && old.text === part.text)?.diagram;
    this.draw(cx);
  }

  draw(cx) {
    const colors = colorsFor(theme()), run = this.run = {};
    this.colors = JSON.stringify(colors);
    const diagrams = this.parts.filter(part => part.kind === "mermaid");
    if (!diagrams.length) return;
    cx.spawn(async cx => {
      for (const part of diagrams) {
        let diagram = { error: "This diagram is too large to draw without Node" };
        // Its own task: one that Herdr kills for running too long never settles.
        const task = cx.spawn(async () => {
          try { diagram = await renderToFile(part.text, { appHome: appHome(), dir: DIAGRAMS, colors, exec, writeTextFile, readTextFile }); }
          catch (error) { diagram = { error: String(error?.message ?? error) }; }
        });
        while (!task.is_done()) await cx.sleep(30);
        if (this.closed || this.run !== run) return;
        part.diagram = diagram;
        cx.notify();
      }
    });
  }

  // The whole file's text, as it is now, including edits that aren't saved yet.
  copyText() { return this.mode === "edit" && this.editor ? this.editor.value() : this.text; }

  copy(cx) {
    cx.write_to_clipboard(this.copyText());
    this.copied = true;
    cx.notify();
    this.copyTimer?.cancel();
    this.copyTimer = cx.timer.after(1500, cx => { this.copied = false; if (!this.closed) cx.notify(); });
  }

  tools(t) {
    const out = [];
    if (!this.error && typeof this.text === "string") out.push(div().id("md-copy").flex_none().px(8).py(4).rounded(6).text_size(11).cursor_pointer()
      .border_1().border_color(t.border).text_color(this.copied ? t.foreground : t.muted).hover(s => s.bg(t.hover))
      .tooltip("Copy the whole file").on_click((_e, cx) => this.copy(cx)).child(this.copied ? "Copied" : "Copy"));
    if (!this.editable) return out;
    const segment = (mode, label) => div().id(`md-${mode}`).px(8).py(3).rounded(5).text_size(11).cursor_pointer()
      .text_color(this.mode === mode ? t.foreground : t.muted)
      .when(this.mode === mode, el => el.bg(t.selected))
      .when(this.mode !== mode, el => el.hover(s => s.bg(t.hover)))
      .on_click((_e, cx) => this.show(mode, cx)).child(label);
    if (this.dirty) out.push(div().id("md-save").flex_none().px(8).py(4).rounded(6).text_size(11).cursor_pointer().bg(t.solid).text_color(t.solid_foreground)
      .on_click((_e, cx) => this.save(cx)).child(this.saving ? "Saving…" : "Save"));
    out.push(h_flex().flex_none().p(2).gap(2).rounded(7).border_1().border_color(t.border).child(segment("view", this.markdown ? "Markdown" : "View")).child(segment("edit", "Edit")));
    return out;
  }

  notice(t) {
    const button = (id, label, act) => div().id(id).px(8).py(3).rounded(6).text_size(12).cursor_pointer().border_1().border_color(t.border)
      .hover(s => s.bg(t.hover)).on_click((_e, cx) => act(cx)).child(label);
    const gone = this.conflict?.text === null;
    return v_flex().flex_none().px(14).py(8).gap(8).border_b(1).border_color(t.border).bg(t.raised).text_size(12)
      .child(div().child(!this.conflict ? this.problem : gone ? "This file was deleted while you were editing it." : "This file changed on disk while you were editing it."))
      .when(Boolean(this.conflict), el => el.child(h_flex().gap(8)
        .child(button("md-mine", "Keep mine", cx => this.keepMine(cx)))
        .child(button("md-disk", gone ? "Discard mine" : "Use the file's", cx => this.useDisk(cx)))));
  }

  render(cx, t) {
    if (this.error) return div().p(12).text_color(t.dim).child(this.error);
    if (this.text === undefined) return div().p(12).text_color(t.dim).child("Loading file…");
    const font = settings();
    const editor = state => Editor.new(state).font_family(font.font_family).text_size(font.font_size).flex_1().min_h(0);
    if (this.markdown && this.colors && this.colors !== JSON.stringify(colorsFor(t))) this.draw(cx);
    return v_flex().id("md-file").flex_1().min_h(0)
      .on_key_down((e, cx) => {
        if (e.keystroke !== "cmd-s") return;
        this.save(cx);
        cx.stop_propagation();
      })
      .when(Boolean(this.conflict || this.problem), el => el.child(this.notice(t)))
      .child(this.mode === "edit" && this.editor ? editor(this.editor)
        : !this.markdown || (this.finding && this.viewer) ? (this.viewer ? editor(this.viewer) : div().p(12).text_color(t.dim).child("Loading file…"))
        : this.preview(t));
  }

  preview(t) {
    return v_flex().id(`md-preview-${this.file.path}`).flex_1().min_h(0).overflow_y_scrollbar().px(PADDING).py(12).gap(10).font_family(FONT)
      .on_size_change((size, cx) => {
        const width = size.width / (settings().zoom || 1);
        if (width === this.width) return;
        this.width = width;
        cx.notify();
      })
      .children(this.parts.map((part, i) => part.kind === "mermaid"
        ? this.diagram(part, i, t)
        : TextView.markdown(`md-text-${this.file.path}-${i}`, part.text).selectable(true)))
      .when(!this.parts.length, el => el.child(div().text_color(t.dim).child("This file is empty")))
      .when(Boolean(this.large), el => el.child(div().text_size(11).text_color(t.dim).child("This file is over 400,000 bytes, so it can't be edited here")));
  }

  diagram(part, i, t) {
    const { path, width, height, error } = part.diagram ?? {};
    if (path) {
      const room = Math.max(80, (this.width ?? width + 2 * PADDING) - 2 * PADDING);
      const scale = Math.max(SMALLEST, Math.min(1, room / width));
      return div().id(`md-diagram-${i}`).w_full().flex_none().overflow_x_scroll()
        .child(image(path).flex_none().w(width * scale).h(height * scale));
    }
    return v_flex().id(`md-diagram-${i}`).flex_none().gap(6).p(10).rounded(6).border_1().border_color(t.border)
      .child(div().text_size(11).text_color(t.dim).child(error ? `Can't draw this diagram: ${error}` : "Drawing diagram…"))
      .when(Boolean(error), el => el.child(div().text_size(12).font_family(settings().font_family).text_color(t.muted).child(part.text)));
  }
}
