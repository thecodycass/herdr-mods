import { View, svg } from "gpui-kit";
import { h_flex } from "gpui-base";
import { agents, appHome, checking, exec, layouts, props, readTextFile, run, setShared, shared, terminals, theme, writeTextFile } from "herdr";
import { BACK_KEY, VIEWS, plan } from "./views.js";
import { addAgentRepos } from "./repos.js";

// These buttons are in every layout's top bar, so they also keep repos.json up to date:
// when an agent runs in a folder that isn't listed, its repo is added. One copy does it.
let watcher = null;
const tried = new Set();   // "machine|folder" already looked at

// A top-bar button: Agent Call, Agent Board, or Back to your own layout.
export default class AgentViews extends View {
  init(_p, cx) {
    this.part = VIEWS[props()?.part] ? props().part : "call";
    if (checking()) return;
    cx.timer.every(10000, (cx) => this.watchRepos(cx));
    this.watchRepos(cx);
  }

  watchRepos(cx) {
    if (watcher && watcher !== this) return;
    watcher = this;
    if (this.busy) return;
    const list = agents().map((a) => {
      const i = a.address.indexOf("/");
      return { cwd: terminals().find((t) => t.address === a.address)?.cwd, machine: i < 0 ? null : a.address.slice(0, i) };
    });
    if (!list.some((a) => a.cwd && !tried.has(`${a.machine ?? ""}|${a.cwd.replace(/\/+$/, "") || "/"}`))) return;
    this.busy = true;
    const file = `${appHome()}/repos.json`;
    cx.spawn(async () => {
      try {
        const added = await addAgentRepos(list, { exec, read: () => readTextFile(file), write: (text, expected) => writeTextFile(file, text, expected) }, tried);
        if (added.length) console.log(`agent-views: repos.json now has ${added.join(", ")}`);
      } catch (e) {
        console.log(`agent-views: couldn't update repos.json: ${e?.message ?? e}`);
      } finally { this.busy = false; }
    });
  }

  close() { if (watcher === this) watcher = null; }

  go() {
    const step = plan(this.part, shared("layout"), shared(BACK_KEY), layouts());
    if (!step) return;
    if (step.remember !== shared(BACK_KEY)) setShared(BACK_KEY, step.remember);
    run("layout.switch", { name: step.target });
  }

  render() {
    // A layout with its own bar colors can pass them: props { fg, muted, hover }.
    const p = props() ?? {}, base = theme();
    const t = { ...base, foreground: p.fg ?? base.foreground, muted: p.muted ?? base.muted, hover: p.hover ?? base.hover };
    const view = VIEWS[this.part], on = shared("layout") === view.layout;
    return h_flex().size_full().items_center().justify_center()
      .child(h_flex().id(`agent-views-${this.part}`).h(26).px(8).gap(5).flex_none().items_center().rounded(6)
        .text_size(12).bg(on ? t.selected : "#00000000").text_color(on ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover).text_color(t.foreground))
        .on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click(() => this.go())
        .child(svg(`mods/agent-views/${view.icon}.svg`).size(14)).child(view.label));
  }
}
