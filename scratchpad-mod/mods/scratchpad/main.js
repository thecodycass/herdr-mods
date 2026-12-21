import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, Editor, EditorState, Input, InputState, Popup, ScrollHandle } from "gpui-base";
import { nextCommand, checking, closeOverlay, exec, focused, terminalRows, terminals, home, layout, notify, openOverlay, pickFolder, props, readTextFile, run, settings, setShared, shared, theme, watchFolder, writeTextFile } from "herdr";
import { isOpen, isMaximized, restore, toggle, toggleMaximized, MAXIMIZED } from "./panel.js";
import { Note, difference, formatDate, freeName, search } from "./notes.js";
import { Preview } from "./preview.js";
import { FindBar, isFind } from "./find-bar.js";
import { selectedText, selectionKey, tidy, titleFor, wanted } from "./selection.js";

const NOTES_SHOWN = 8;   // more notes than this and the list scrolls

const folder = () => `${home()}/Documents/Scratchpad`;
const path = name => `${folder()}/${name}.md`;

async function command(...args) {
  const result = await exec(args[0], args.slice(1));
  if (result.code !== 0) throw new Error(result.stderr.trim());
  return result.stdout;
}

const files = {
  // Newest first.
  names: async (dir = folder()) => (await command("ls", "-t", dir)).split("\n").filter(file => file.endsWith(".md")).map(file => file.slice(0, -3)),
  read: name => readTextFile(path(name)),
  write: (name, text, expected) => writeTextFile(path(name), text, expected),
  edited: async name => new Date(Number(await command("date", "-r", path(name), "+%s")) * 1000),
  move: (from, to) => command("mv", path(from), path(to)),
};

const findPanel = node => node?.id === "panel" ? node : (node?.children ?? []).map(findPanel).find(Boolean);

export default class ScratchPad extends View {
  init(_props, cx) {
    this.part = props()?.part;
    if (this.part === "add") return;
    this.button = this.part === "button";
    if (this.button) {
      this.remember();
      // If something else closes the panel while it's maximized, put back what it covered.
      if (!checking()) cx.timer.every(1000, () => {
        const l = layout(), panel = l && findPanel(l);
        if (panel?.hidden && shared(MAXIMIZED) && !isMaximized(l)) { restore(l, run, shared(MAXIMIZED)); setShared(MAXIMIZED, null); }
      });
      // A find key that reaches the button goes on to the notes.
      if (!checking()) cx.spawn(async () => { for (;;) { const c = await nextCommand(); if (c.startsWith("find")) setShared("scratchpad.find", c + "\0" + Date.now()); } });
      return;
    }
    this.note = new Note(files);
    this.jobs = [];
    this.preview = new Preview();
    this.editor = EditorState.new({ language: "text", value: "", line_numbers: false, folding: false, soft_wrap: true });
    // What an agent changes goes in as an edit. The editor's set_value would move the cursor and clear undo.
    this.text = {
      value: () => this.editor.value(),
      set_value: next => {
        const cursor = this.editor.selected_range(), { start, end, text } = difference(this.editor.value(), next);
        const moved = at => Math.min(next.length, at > start && at >= end ? at + text.length - (end - start) : at);
        this.editor.set_selected_range({ start, end });
        this.editor.replace(text);
        this.editor.set_selected_range({ start: moved(cursor.start), end: moved(cursor.end) });
      },
    };
    this.title = InputState.new({ placeholder: "Name this note" });
    this.query = InputState.new({ placeholder: "Search notes" });
    this.listScroll = ScrollHandle.new();
    this.handle = cx.focus_handle();
    // Finding shows the note's text with the matches highlighted. Replacing goes in as an edit, so
    // Cmd-Z undoes it. Closing puts the cursor on the match it was at.
    this.finder = new FindBar({
      text: () => this.editor.value(),
      from: () => this.editor.selected_range().start,
      replace: (start, end, text) => { this.editor.set_selected_range({ start, end }); this.editor.replace(text); },
      closed: (cx, hit) => { if (!this.viewing) { if (hit) this.editor.set_selected_range(hit); this.editor.focus(); } cx.notify(); },
    });
    if (checking()) return;
    this.findSeen = shared("scratchpad.find");
    // Ctrl-F and Cmd-F come from keys.json as "find" while the notes have the keyboard.
    cx.spawn(async cx => { for (;;) this.finder.command(await nextCommand(), cx); });
    this.editor.on("change", (_e, cx) => {
      const edit = this.edits = (this.edits ?? 0) + 1;
      cx.timer.after(400, cx => { if (edit === this.edits) this.sync(cx); });
    });
    for (const event of ["submit", "blur"]) this.title.on(event, (_e, cx) => this.rename(cx));
    this.query.on("change", (_e, cx) => cx.notify());
    this.query.on("submit", (_e, cx) => {
      const first = search(this.notes ?? [], this.query.value())[0];
      if (first) this.open(first.name, cx);
    });
    this.later(cx, async () => {
      await command("mkdir", "-p", folder());
      const last = localStorage.getItem("open");
      if (last) await this.load(last);
    });
    cx.spawn(async cx => {
      for (;;) {
        try { await watchFolder(folder()); }
        catch { await cx.sleep(5000); }
        this.sync(cx);
      }
    });
  }

  // Herdr's tab row only reopens the panels in this list when you switch back to a space.
  remember() {
    const panels = shared("workspace.panels") ?? ["files", "changes"];
    if (!checking() && !panels.includes("scratchpad")) setShared("workspace.panels", [...panels, "scratchpad"]);
  }

  async close() {
    if (this.button && this.floating) closeOverlay(this.floating);
    if (this.part) return;
    await this.note.sync(this.text);
    await localStorage.flush();
  }

  // Runs one job at a time, so saving, renaming and opening can't overlap.
  later(cx, job, failed = "Not saved") {
    this.jobs.push({ job, failed });
    if (this.jobs.length > 1) return;
    cx.spawn(async cx => {
      while (this.jobs.length) {
        const { job, failed } = this.jobs[0];
        try {
          await job();
          this.edited = this.note.name ? formatDate(await files.edited(this.note.name)) : null;
          this.problem = null;
        } catch (error) { this.problem = `${failed}: ${error?.message ?? error}`; }
        this.jobs.shift();
      }
      // Leaves a name that's being typed alone.
      if (this.note.name !== this.shown) this.showName(this.title.value() !== (this.shown ?? ""));
      cx.notify();
    });
  }

  showName(typing = false) {
    this.shown = this.note.name;
    if (!typing) this.title.set_value(this.shown ?? "");
    localStorage.setItem("open", this.shown ?? "");
  }

  sync(cx) {
    this.later(cx, () => this.note.sync(this.text));
  }

  rename(cx) {
    const title = this.title.value(), note = this.note;
    if (title === (note.name ?? "")) return;
    this.later(cx, async () => {
      if (note !== this.note) return;
      await note.rename(title, this.text);
      this.showName();
    });
  }

  async load(name) {
    const text = name && await files.read(name);
    await this.note.sync(this.text);
    this.note = typeof text === "string" ? new Note(files, name, text) : new Note(files);
    this.editor.set_value(text ?? "");
    this.showName();
  }

  find(cx) { this.finder.show(cx); }

  // Clicking a line while finding: edit the note there.
  editAt(offset, cx) {
    this.viewing = false;
    this.finder.close(cx);
    this.editor.set_selected_range({ start: offset, end: offset });
    this.editor.focus();
  }

  open(name, cx) {
    this.menu = false;
    this.rename(cx);
    this.later(cx, () => this.load(name));
    if (!name) {
      this.viewing = false;
      this.title.focus();
    } else if (!this.viewing) this.editor.focus();
    cx.notify();
  }

  remove(cx) {
    const name = this.note.name;
    this.actions = null;
    this.later(cx, async () => {
      await this.note.sync(this.text);
      await command("trash", path(name));
      if (this.note.name === name) await this.load(null);
    }, "Not removed");
    cx.notify();
  }

  download(cx) {
    const name = this.note.name;
    this.actions = null;
    cx.notify();
    cx.spawn(async cx => {
      const target = await pickFolder({ prompt: "Download" });
      if (target) this.later(cx, async () => {
        await this.note.sync(this.text);
        const copy = `${target}/${freeName(name, await files.names(target))}.md`;
        await command("cp", path(name), copy);
        notify({ title: "Note downloaded", body: copy });
      }, "Not downloaded");
    });
  }

  toggleMenu(open, cx) {
    this.menu = open;
    cx.notify();
    if (!open) return;
    this.query.set_value("");
    this.query.focus();
    this.later(cx, async () => {
      await this.note.sync(this.text);
      this.notes = await Promise.all((await files.names()).map(async name => ({ name, text: await files.read(name).catch(() => null) ?? "" })));
    });
  }

  render(cx) {
    const t = theme();
    if (this.part === "add") return this.renderAdd(t);
    if (this.button) {
      this.watchSelection(cx);
      return this.renderButton(t);
    }
    // The floating button asked for a note to be shown.
    const ask = shared("scratchpad.open");
    if (wanted(ask, this.asked)) {
      this.asked = ask.at;
      cx.timer.after(0, cx => this.show(ask.name, cx));
    }
    return this.renderNotes(t, cx);
  }

  // Shows the note without taking the keyboard, so you can keep typing to your agent.
  show(name, cx) {
    this.menu = false;
    this.viewing = false;
    this.rename(cx);
    this.later(cx, () => this.load(name));
    cx.notify();
  }

  // The tab row's button is always there, so it floats "Add to scratchpad" by text selected in a terminal.
  watchSelection(cx) {
    const key = selectionKey(focused());
    if (key === this.selected) return;
    this.selected = key;
    if (this.floating) closeOverlay(this.floating);
    this.floating = null;
    if (!key || checking()) return;
    // Waits for the drag to stop.
    cx.timer.after(350, () => {
      if (this.selected !== key || this.floating) return;
      this.floating = openOverlay({
        mod: "scratchpad", kind: "window", frame: "none", at: "pointer",
        props: { part: "add", terminal: focused()?.terminal },
      });
    });
  }

  renderAdd(t) {
    return h_flex().id("scratchpad-add").h(28).px(10).gap(6).items_center().rounded(8).text_size(12)
      // Orange, so it stands out against the terminal.
      .bg("#f97316").border_1().border_color("#ea580c").shadow_md().text_color("#ffffff").font_semibold()
      .cursor_pointer().hover(s => s.bg("#ea580c"))
      .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
      .on_click((_e, cx) => this.add(cx))
      .child(svg("mods/scratchpad/notepad.svg").size(14)).child(this.adding ? "Adding…" : "Add to scratchpad");
  }

  // Copies the selection into a new note and shows it.
  add(cx) {
    if (this.adding) return;
    this.adding = true;
    cx.notify();
    const { terminal, overlay } = props();
    // Reads the selection off the screen, which works for every machine. The clipboard is only
    // the fallback, for a terminal whose view can't be read.
    const selection = terminals().find(t => t.address === terminal)?.selection ?? (focused()?.terminal === terminal ? focused().selection : null);
    const direct = selection ? selectedText((from, count) => terminalRows(terminal, from, count), selection) : "";
    const before = direct ? undefined : cx.read_from_clipboard();
    if (!direct) run("terminal.copy", { terminal });
    cx.spawn(async cx => {
      let raw = direct;
      // Another machine's copy comes back through that machine, so it waits up to a second for it.
      for (let i = 0; !raw && i < 20; i++) {
        await cx.sleep(50);
        const now = cx.read_from_clipboard();
        if (now && now !== before) raw = now;
      }
      // Copy on select may have put it there already, so the clipboard didn't change.
      if (!raw) raw = cx.read_from_clipboard();
      const text = tidy(raw ?? "");
      // Leaves the clipboard as it was for people who turned off copy on select.
      if (!direct && settings().copy_on_select === false && before !== undefined) cx.write_to_clipboard(before);
      try {
        if (!text) throw new Error("Nothing was selected");
        await command("mkdir", "-p", folder());
        const note = new Note(files);
        await note.create(titleFor(text), `${text}\n`);
        setShared("scratchpad.open", { name: note.name, at: Date.now() });
        if (!isOpen(layout())) toggle(layout(), run);
        run("terminal.clear_selection", { terminal });
      } catch (error) {
        notify({ title: "Not added to the scratch pad", body: String(error?.message ?? error), level: "error" });
      }
      closeOverlay(overlay);
    });
  }

  // Matches the Files and Changes buttons in Herdr's tab row.
  renderButton(t) {
    const on = isOpen(layout());
    return h_flex().size_full().items_center().bg(t.chrome).border_b(1).border_color(t.border)
      .child(h_flex().id("panel-scratchpad").h(26).px(8).gap(5).flex_none().items_center().rounded(6)
        .text_size(12).bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover)).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click(() => { const closing = isOpen(layout()); toggle(layout(), run, shared(MAXIMIZED)); if (closing) setShared(MAXIMIZED, null); })
        .child(svg("mods/scratchpad/notepad.svg").size(14)).child("Scratch Pad"));
  }

  // Double-clicking the header makes the notes fill the space beside them, and again puts it back.
  toggleMaximized() { toggleMaximized(layout(), run, shared, setShared); }

  renderNotes(t, cx) {
    const { font_family, font_size } = settings();
    const own = el => el.on_mouse_down("left", (_e, cx) => cx.stop_propagation());   // controls keep double-clicks
    const maximized = isMaximized(layout());
    this.finder.sync(cx);
    if (shared("scratchpad.find") !== this.findSeen) { this.findSeen = shared("scratchpad.find"); const c = String(this.findSeen).split("\0")[0]; cx.timer.after(0, cx => this.finder.command(c.startsWith("find") ? c : "find", cx)); }
    return v_flex().id("scratchpad").size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border).text_color(t.foreground).text_size(13)
      .track_focus(this.handle)
      .on_key_down((e, cx) => { if (isFind(e)) { this.find(cx); cx.stop_propagation(); } })
      .child(h_flex().id("scratchpad-header").h(54).flex_none().px(14).gap(6).items_center().border_b(1).border_color(t.border)
        .tooltip(maximized ? "Double-click to make it smaller again" : "Double-click to fill the window")
        .on_mouse_down("left", (e, _cx) => { if (e.click_count === 2) this.toggleMaximized(); })
        .child(v_flex().flex_1().min_w(0).gap(1)
          .child(own(div().id("note-title")).font_semibold().child(Input.new(this.title).h(22).text_color(t.foreground)))
          .when(Boolean(this.edited), el => el.child(div().truncate().text_size(11).text_color(t.dim).child(this.edited))))
        .child(own(h_flex().id("note-markdown")).h(26).px(8).flex_none().items_center().rounded(6).text_size(12).cursor_pointer()
          .text_color(this.viewing ? t.foreground : t.muted).when(Boolean(this.viewing), el => el.bg(t.selected)).hover(s => s.bg(t.hover))
          .tooltip(this.viewing ? "Edit this note" : "View as Markdown")
          .on_click((_e, cx) => { this.finder.close(cx); this.viewing = !this.viewing; cx.notify(); }).child("Markdown"))
        .child(own(div().id("note-find")).flex_none().p(5).rounded(6).text_color(this.finder.open ? t.foreground : t.muted).cursor_pointer()
          .when(this.finder.open, el => el.bg(t.selected)).hover(s => s.bg(t.hover)).tooltip("Find in this note (Ctrl-F)")
          .on_click((_e, cx) => this.finder.open ? this.finder.close(cx) : this.find(cx)).child(svg("mods/scratchpad/search.svg").size(14)))
        .child(this.renderMenu(t))
        .child(own(div().id("note-new")).flex_none().p(5).rounded(6).text_color(t.muted).cursor_pointer().hover(s => s.bg(t.hover)).tooltip("New note")
          .on_click((_e, cx) => this.open(null, cx)).child(svg("mods/workspace-chrome/plus.svg").size(14)))
        .when(Boolean(this.note.name), el => el.child(this.renderActions(t))))
      .when(this.finder.open, el => el.child(this.finder.render(t, "note-find-bar")))
      .when(Boolean(this.problem), el => el.child(div().flex_none().px(14).py(8).text_size(12).text_color(t.blocked).child(this.problem)))
      .child(this.finder.open ? v_flex().flex_1().min_h(0).px(3).py(4).child(this.finder.renderText(t, "note-found-text", { font_family, font_size }, (offset, cx) => this.editAt(offset, cx)))
        : this.viewing ? this.preview.render(this.editor.value(), cx, t) : v_flex().flex_1().min_h(0).px(7).py(8)
        .child(Editor.new(this.editor).font_family(font_family).text_size(font_size).flex_1().min_h(0)));
  }

  renderMenu(t) {
    const open = Boolean(this.menu);
    // Opens on press, because pressing outside the list closes it first.
    const trigger = h_flex().id("notes-menu").h(26).px(8).gap(5).flex_none().items_center().rounded(6).text_size(12).cursor_pointer()
      .text_color(open ? t.foreground : t.muted).when(open, el => el.bg(t.selected)).hover(s => s.bg(t.hover))
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.toggleMenu(!open, cx); })
      .child("Notes").child(svg("mods/files/chevron-down.svg").size(12));
    return Popup.new("notes-popup", trigger).anchor("top_right").when(open, el => el.content(this.renderList(t)));
  }

  renderActions(t) {
    const show = (actions, cx) => { this.actions = actions; this.copied = false; cx.notify(); };
    const open = Boolean(this.actions);
    const trigger = div().id("note-actions").flex_none().p(5).rounded(6).cursor_pointer().text_color(open ? t.foreground : t.muted)
      .when(open, el => el.bg(t.selected)).hover(s => s.bg(t.hover)).tooltip("Note actions")
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); show(open ? null : "menu", cx); }).child(svg("mods/scratchpad/dots.svg").size(14));
    const item = (id, label, act) => div().id(`note-${id}`).px(10).py(5).rounded(6).cursor_pointer().hover(s => s.bg(t.hover)).on_click((_e, cx) => act(cx)).child(label);
    const button = (id, label, act) => div().id(`note-${id}`).px(10).py(4).rounded(6).text_size(12).cursor_pointer().border_1().border_color(t.border).hover(s => s.bg(t.hover)).on_click((_e, cx) => act(cx)).child(label);
    const list = () => v_flex().id("note-actions-list").w(this.actions === "sure" ? 220 : 150).p(4).rounded(8).border_1().border_color(t.border).bg(t.popover).shadow_md()
      .on_mouse_down_out((_e, cx) => show(null, cx))
      .children(this.actions === "sure" ? [
        v_flex().p(8).gap(10)
          .child(div().font_semibold().child("Are you sure?"))
          .child(div().text_size(12).text_color(t.muted).child("This note will move to the Trash."))
          .child(h_flex().gap(8).justify_end()
            .child(button("keep", "Cancel", cx => show(null, cx)))
            .child(button("remove-sure", "Remove", cx => this.remove(cx)).text_color(t.blocked))),
      ] : [
        item("copy", this.copied ? "Copied" : "Copy", cx => { cx.write_to_clipboard(this.editor.value()); this.copied = true; cx.notify(); }),
        item("download", "Download", cx => this.download(cx)),
        item("remove", "Remove", cx => show("sure", cx)).text_color(t.blocked),
      ]);
    return Popup.new("note-actions-popup", trigger).anchor("top_right").when(open, el => el.content(list()));
  }

  renderList(t) {
    const found = search(this.notes ?? [], this.query.value());
    return v_flex().id("notes-list").w(260).rounded(8).border_1().border_color(t.border).bg(t.popover).shadow_md()
      .on_mouse_down_out((_e, cx) => this.toggleMenu(false, cx))
      .on_key_down((e, cx) => { if (e.keystroke === "escape") this.toggleMenu(false, cx); })
      .child(div().px(12).py(8).border_b(1).border_color(t.border).child(Input.new(this.query).h(28).text_color(t.foreground)))
      .child(v_flex().id("notes-found").p(4).overflow_y_scrollbar().mode("always").track_scroll(this.listScroll)
        // A fixed height once the list is long, so it scrolls instead of running past the panel.
        .when(found.length > NOTES_SHOWN, el => el.h(300))
        .children(found.map(({ name }) => div().id(`note-${name}`).px(10).py(5).flex_none().rounded(6).truncate().cursor_pointer()
          .when(name === this.note.name, el => el.bg(t.selected)).hover(s => s.bg(t.hover))
          .on_click((_e, cx) => this.open(name, cx)).child(name)))
        .when(!found.length, el => el.child(div().px(10).py(5).text_color(t.dim).child(this.notes?.length ? "No notes found" : "No notes yet"))));
  }
}
