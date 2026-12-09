// Herdr's Files mod (Apache-2.0), changed to open files through document.js.
import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { spaces, panes, focused, exec, watchFolder, theme, window, shared, setShared, layout, run } from "herdr";
import { isMaximized, toggleMaximized, restore, MAXIMIZED } from "./panel.js";

// Controls in the header keep their double-clicks to themselves.
const findPanel = node => node?.id === "panel" ? node : (node?.children ?? []).map(findPanel).find(Boolean);
const own = el => el.on_mouse_down("left", (_e, cx) => cx.stop_propagation());
import { OpenFile } from "./document.js";
import { Drafts } from "./save.js";
import { crumbs } from "./crumbs.js";

// The panels share data in one VM, but their host tasks belong to separate copies.
const scans = globalThis[Symbol.for("herdr.repoStatus.v2")] ??= new Map();

async function repoStatus(root, on, { after, visiting, urgent, allowInactive }, cx, current) {
  const repo = JSON.stringify([on, root]), now = Date.now();
  for (const [key, scan] of scans) {
    if (scan.pollAt <= now || (!scan.pollAt && scan.task.is_done())) scans.delete(key);
  }
  while (current()) {
    let scan = scans.get(repo);
    const pending = scan && !scan.pollAt && !scan.task.is_done();
    const reusable = scan?.status?.code === 0 && Date.now() < scan.pollAt
      && (scan.started >= after || (!urgent && Date.now() < scan.watchAt));
    if (!reusable && (!pending || (visiting && scan.started !== undefined && scan.started < after))) {
      if (!allowInactive && window()?.active === false) return null;
      const next = {};
      next.task = cx.spawn(async cx => {
        await cx.sleep(25); // Let both listeners for a watch batch join before starting Git.
        if (!allowInactive && window()?.active === false) return;
        next.started = Date.now();
        try {
          next.status = await exec("git", ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v1", "-z", "--no-renames", "--untracked-files=all"], { cwd: root, on });
        } catch (error) {
          next.error = error;
        } finally {
          const finished = Date.now(), duration = finished - next.started;
          const delay = duration < 500 ? 0 : Math.min(60000, 5 * duration);
          next.watchAt = finished + delay;
          next.pollAt = finished + Math.max(10000, delay);
          if (next.status?.code !== 0 && scans.get(repo) === next) scans.delete(repo);
        }
      });
      scans.set(repo, next);
      scan = next;
    }
    // Resume through our own host task, so another copy's close cannot cancel our follow-up work.
    while (current() && !scan.pollAt && !scan.task.is_done()) await cx.sleep(50);
    if (!current()) return null;
    if (!scan.pollAt) continue; // The scanning copy closed or reloaded.
    return scan;
  }
  return null;
}

function location() {
  const space = spaces().find(s => s.active), f = focused();
  const pane = f?.pane ? panes().find(p => p.pane === f.pane) : null;
  const on = f?.pane === null ? (f.terminal?.includes("/") ? f.terminal.split("/")[0] : null) : space?.machine ?? null;
  return { cwd: pane?.cwd || f?.cwd || space?.folder, on, space: space?.id };
}
const PER_FOLDER = 500, TOTAL = 5000;

async function directory(path, on) {
  const windowsDirectory = async () => {
    // Windows PowerShell otherwise uses the console code page; exec decodes UTF-8.
    // Links keep directory attributes even when dangling; check their target.
    // Other reparse points (OneDrive's folders) have no LinkType and are folders.
    // PowerShell reads curly single quotes as quotes too, so they're doubled like '.
    const r = await exec("powershell", ["-NoProfile", "-Command", "[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false); & { param($p) @(Get-ChildItem -LiteralPath $p -Force -ErrorAction Stop | Where-Object Name -ne '.git' | Select-Object -First 501 | ForEach-Object { @{ name=$_.Name; dir=($_.PSIsContainer -and (-not ($_.Attributes -band [IO.FileAttributes]::ReparsePoint) -or -not $_.LinkType -or ($_.Target -and [IO.Directory]::Exists(([IO.Path]::Combine([IO.Path]::GetDirectoryName($_.FullName), $_.Target[0])))))) } }) | ConvertTo-Json -Compress } '" + path.replace(/['‘’‚‛]/g, "$&$&") + "'"], { on });
    if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
    const result = JSON.parse(r.stdout || "[]");
    return Array.isArray(result) ? result : [result];
  };
  if (!on && window()?.platform === "windows") return windowsDirectory();
  const script = 'n=0; for p in "$1"/* "$1"/.[!.]* "$1"/..?*; do [ -e "$p" ] || [ -L "$p" ] || continue; name=${p##*/}; [ "$name" = .git ] && continue; if [ -d "$p" ]; then kind=d; else kind=f; fi; printf "%s\\0%s\\0" "$kind" "$name"; n=$((n+1)); [ "$n" -gt 500 ] && break; done; test -d "$1"';
  let r;
  try { r = await exec("sh", ["-c", script, "files", path], { on }); }
  catch (e) {
    if (on && String(e).includes("cannot start sh: program not found")) return windowsDirectory();
    throw e;
  }
  if (r.code !== 0) throw new Error(r.stderr || "Cannot list this folder");
  const fields = r.stdout.split("\0"), out = [];
  for (let i = 0; i + 1 < fields.length; i += 2) out.push({ name: fields[i + 1], dir: fields[i] === "d" });
  return out;
}

export default class Files extends View {
  init(_props, cx) {
    this.saved = new Map(); this.unsaved = new Map(); this.drafts = new Drafts(localStorage);
    // The image viewer is installed separately, and may be missing.
    cx.spawn(async () => { this.images = await import("./image-viewer/viewer.js").catch(() => null); });
    this.entries = new Map(); this.folders = new Set(); this.pending = new Set(); this.marks = {}; this.homes = new Map();
    this.refresh(cx);
    cx.timer.every(500, cx => this.refreshIfDue(cx));
    // If the panel closes while it's maximized, put back what it covered.
    cx.timer.every(1000, () => {
      const l = layout(), saved = shared(MAXIMIZED), panel = l && findPanel(l);
      if (saved && panel?.hidden) { restore(l, run, saved); setShared(MAXIMIZED, null); }
    });
  }

  async close() {
    this.doc?.keep();
    await localStorage.flush();
  }

  refreshIfDue(cx) {
    const active = window()?.active !== false, context = this.context;
    const refocused = active && this.windowActive === false;
    this.windowActive = active;
    if (!context) return;
    if (refocused && (context.dirtyAt || !context.watch)) context.catchUp = true;
    if (!active || this.loading) return;
    const now = Date.now();
    if (context.catchUp || (context.dirtyAt && now >= context.watchAt) || now >= context.pollAt) this.refresh(cx);
  }

  watch(root, context, cx) {
    if (context.on || context.watch?.root === root) return;
    context.watch?.pending?.cancel();
    const watch = { root };
    context.watch = watch;
    cx.spawn(async cx => {
      try {
        while (this.context === context && context.watch === watch) {
          watch.pending = watchFolder(root);
          const paths = await watch.pending;
          if (paths.length && context.watch === watch && this.current(context)) {
            context.dirtyAt = Date.now() + 1;
            this.refreshIfDue(cx);
          }
        }
      } catch {
        if (context.watch === watch) context.watch = null;
      }
    });
  }

  // The terminal's folder, or the one picked in the header until the terminal moves.
  here() {
    const base = location();
    if (this.browse?.from !== JSON.stringify(base)) {
      this.browse = null;
      return base;
    }
    return { ...base, cwd: this.browse.path };
  }

  key() { return JSON.stringify(this.here()); }

  go(path, cx) {
    const base = location();
    this.browse = path === base.cwd ? null : { from: JSON.stringify(base), path };
    cx.notify();
  }

  home(on, cx) {
    const machine = on ?? "";
    if (this.homes.has(machine) || (!on && window()?.platform === "windows")) return this.homes.get(machine);
    this.homes.set(machine, null);
    cx.spawn(async cx => {
      const r = await exec("sh", ["-c", 'printf %s "$HOME"'], { on }).catch(() => null);
      if (r?.code === 0 && r.stdout.startsWith("/")) { this.homes.set(machine, r.stdout); cx.notify(); }
    });
    return null;
  }

  current(context) {
    return this.context === context && this.key() === context.key;
  }

  async loadFolder(path, context) {
    const { on, cwd: root } = context;
    const entries = await directory(path ? `${root}/${path}` : root, on);
    if (!this.current(context) || (path && !this.folders.has(path))) return;
    const used = [...this.entries.entries()].filter(([p]) => p !== path).reduce((n, [, e]) => n + e.length, 0);
    this.entries.set(path, entries.slice(0, Math.max(0, Math.min(PER_FOLDER, TOTAL - used))).sort((a, b) => Number(b.dir) - Number(a.dir) || a.name.localeCompare(b.name)));
    if (entries.length > PER_FOLDER || used + entries.length > TOTAL) this.limited = true;
  }

  refresh(cx) {
    const here = this.here(), { cwd, on, space } = here, next = JSON.stringify(here);
    const visiting = next !== this.context?.key;
    if (visiting) {
      const editing = Boolean(this.doc?.dirty), stay = editing && this.context.space === space;
      if (this.context) {
        this.saved.set(this.context.key, { folders: this.folders, file: this.doc?.file });
        if (editing && !stay) this.unsaved.set(this.context.space, this.doc.file);
        this.context.watch?.pending?.cancel();
      }
      const saved = this.saved.get(next);
      this.context = { key: next, cwd, on, space, dirtyAt: 0 }; this.root = cwd; this.on = on; this.entries = new Map(); this.folders = new Set(saved?.folders);
      this.pending = new Set(); this.marks = {}; this.error = null; this.limited = false;
      this.loading = false;
      if (!stay) {
        this.show(this.unsaved.get(space) ?? saved?.file, cx);
        this.unsaved.delete(space);
      }
    }
    const context = this.context;
    const now = Date.now();
    if (!cwd) {
      context.catchUp = false;
      context.dirtyAt = 0;
      context.pollAt = now + 10000;
      return;
    }
    if (this.loading) return;
    if (context.catchUp && !context.dirtyAt) context.dirtyAt = now + 1;
    const request = {
      after: visiting ? now + 1 : context.dirtyAt || (context.lastStatus ?? -1) + 1,
      visiting,
      urgent: visiting || context.catchUp,
      allowInactive: visiting,
    };
    context.catchUp = false;
    context.pollAt = context.watchAt = now + 10000;
    this.loading = true;
    this.limited = false;
    cx.spawn(async cx => {
      try {
        this.watch(cwd, context, cx);
        const dirtyAtListing = context.dirtyAt;
        for (const path of ["", ...this.folders]) {
          if (!this.current(context)) return;
          await this.loadFolder(path, context);
        }
        const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd, on }).catch(() => null);
        if (!this.current(context)) return;
        const marks = {};
        let covered = dirtyAtListing;
        if (top?.code === 0) {
          const root = top.stdout.trim();
          const scan = await repoStatus(root, on, request, cx, () => this.context === context);
          if (!scan || !this.current(context)) return;
          const { status, started, pollAt, watchAt } = scan;
          context.lastStatus = started;
          context.pollAt = pollAt;
          context.watchAt = watchAt;
          covered = Math.min(dirtyAtListing, started);
          if (request.urgent && request.after > started) context.catchUp = true;
          if (status?.code === 0) for (const entry of status.stdout.split("\0").filter(Boolean).slice(0, TOTAL)) {
            const xy = entry.slice(0, 2);
            marks[`${root}/${entry.slice(3)}`] = xy === "??" || xy.includes("A") ? "A" : xy.includes("U") ? "U" : xy.includes("D") ? "D" : "M";
          }
        } else {
          context.watchAt = Date.now();
        }
        if (!this.current(context)) return;
        if (context.dirtyAt <= covered) context.dirtyAt = 0;
        this.marks = marks; this.error = null;
      } catch (e) { if (this.current(context)) this.error = String(e); }
      finally {
        if (this.context === context) this.loading = false;
        cx.notify();
      }
    });
  }

  toggle(path, cx) {
    if (this.folders.has(path)) {
      for (const folder of [...this.folders]) if (folder === path || folder.startsWith(path + "/")) {
        this.folders.delete(folder);
        this.entries.delete(folder);
      }
    } else {
      this.folders.add(path);
      if (!this.entries.has(path) && !this.pending.has(path)) {
        const context = this.context;
        this.pending.add(path);
        cx.spawn(async cx => {
          try { await this.loadFolder(path, context); }
          catch (e) { if (this.current(context)) this.error = String(e); }
          finally { if (this.context === context) this.pending.delete(path); cx.notify(); }
        });
      }
    }
    cx.notify();
  }

  // Shows the file link.js asked for. An old request is left over from before a restart.
  openClicked(cx) {
    const clicked = shared("md-files.open");
    if (!clicked || clicked.at === this.clickedAt || Date.now() - clicked.at > 10000) return;
    this.clickedAt = clicked.at;
    const { path, on, line } = clicked;
    this.show({ name: path.startsWith(`${this.root}/`) ? path.slice(this.root.length + 1) : path, path, on, line }, cx);
  }

  show(file, cx) {
    this.doc?.close();
    if (!file) this.doc = null;
    else if (this.images?.isImage(file.path)) this.doc = new this.images.OpenImage(file, cx);
    else this.doc = new OpenFile(file, this.drafts, cx);
  }

  rows(prefix, depth, out, t) {
    if (out.length >= TOTAL || depth > 40) return out;
    for (const entry of this.entries.get(prefix) ?? []) {
      if (out.length >= TOTAL) break;
      const path = prefix ? `${prefix}/${entry.name}` : entry.name, open = this.folders.has(path), mark = this.marks[`${this.root}/${path}`];
      const file = { name: path, path: `${this.root === "/" ? "" : this.root}/${path}`, on: this.on };
      out.push(h_flex().id(`file-${path}`).h(28).flex_none().pl(8 + depth * 18).pr(8).gap(7).items_center().rounded(7).cursor_pointer().hover(s => s.bg(t.hover))
        .on_click((_e, cx) => { if (entry.dir) return this.toggle(path, cx); this.show(file, cx); cx.notify(); })
        .child(entry.dir ? svg(`mods/files/chevron-${open ? "down" : "right"}.svg`).size(12).flex_none().text_color(t.dim) : div().w(12).flex_none())
        .child(svg(`mods/files/${entry.dir ? "folder" : "file"}.svg`).size(14).flex_none().text_color(t.muted))
        .child(div().flex_1().min_w(0).truncate().child(entry.name))
        .when(!entry.dir && this.drafts.has(file), el => el.child(div().flex_none().text_size(11).text_color(t.accent).child("Unsaved")))
        .when(Boolean(mark), el => el.child(div().text_size(11).text_color(mark === "A" ? t.ansi2 : mark === "D" || mark === "U" ? t.ansi1 : t.blocked).child(mark))));
      if (entry.dir && open) this.rows(path, depth + 1, out, t);
    }
    return out;
  }

  // The folder shown, as folders to click: ~ and the ones above lead out of the terminal's folder.
  path(t, cx) {
    const list = crumbs(this.root, this.home(this.on, cx));
    const out = [];
    list.forEach((crumb, i) => {
      const last = i === list.length - 1;
      if (i > 0 && list[i - 1].label !== "/") out.push(div().flex_none().text_color(t.dim).child("/"));
      out.push(own(div().id(`files-crumb-${i}`)).flex_none().px(3).rounded(4).max_w(150).truncate()
        .text_color(last ? t.foreground : t.muted)
        .when(!last && crumb.path !== null, el => el.cursor_pointer().hover(s => s.bg(t.hover).text_color(t.foreground))
          .on_click((_e, cx) => this.go(crumb.path, cx)))
        .child(crumb.label));
    });
    return h_flex().id("files-path").flex_1().min_w(0).justify_end().overflow_hidden().gap(1).text_size(12).children(out);
  }

  render(cx) {
    if (this.key() !== this.context?.key) this.refresh(cx);
    else this.refreshIfDue(cx);
    this.openClicked(cx);
    const t = theme(), doc = this.doc;
    const title = doc ? (doc.markdown ? doc.file.name.split("/").pop() : doc.file.name) : this.root?.split(/[\\/]/).pop() ?? "";
    return v_flex().id("files").size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border).text_color(t.foreground).text_size(13)
      // Double-clicking the header makes the panel fill the space beside it, and again puts it back.
      .child(h_flex().id("files-header").h(42).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
        .tooltip(isMaximized(layout()) ? "Double-click to make it smaller again" : "Double-click to fill the window")
        .on_mouse_down("left", (e, _cx) => { if (e.click_count === 2) toggleMaximized(layout(), run, shared, setShared); })
        .when(Boolean(doc), el => el.child(own(div().id("files-back")).w(20).cursor_pointer().text_color(t.muted).on_click((_e, cx) => { this.show(null, cx); cx.notify(); }).child("←")))
        .child(div().font_semibold().child("Files"))
        .child(doc ? div().flex_1().min_w(0).truncate().text_right().text_size(12).text_color(t.dim).child(title) : this.path(t, cx))
        .children((doc?.tools(t) ?? []).map(own)))
      .when(!doc && Boolean(this.browse), el => el.child(h_flex().h(30).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border).bg(t.raised).text_size(12)
        .child(div().flex_1().min_w(0).truncate().text_color(t.dim).child("Not following the terminal"))
        .child(div().id("files-follow").flex_none().px(8).py(2).rounded(6).cursor_pointer().text_color(t.accent).hover(s => s.bg(t.hover))
          .on_click((_e, cx) => { this.browse = null; cx.notify(); }).child("Follow terminal"))))
      .when(!doc, el => el.child(v_flex().id("files-tree").flex_1().min_h(0).overflow_y_scrollbar().p(6).children(this.rows("", 0, [], t))
        .when(Boolean(this.error) || !this.entries.get("")?.length, el => el.child(div().p(8).text_size(12).text_color(t.dim).child(this.error || (this.loading ? "Loading files…" : this.root ? "No files" : "No folder"))))
        .when(this.limited, el => el.child(div().p(8).text_size(11).text_color(t.dim).child("File list limited to 500 entries per folder and 5,000 total")))))
      .when(Boolean(doc), el => el.child(doc.render(cx, t)));
  }
}
