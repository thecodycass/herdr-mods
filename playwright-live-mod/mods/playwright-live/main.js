// Playwright Live: live pictures of the Playwright browsers your agents use, in the side panel.
// The button in the tab row opens it and shows how many agents have a browser open. A relay
// (watch/relay.js) watches every machine with terminals: while the panel is open it collects a
// picture of each browser's tab every second; while it's closed it only counts the browsers.
import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { appHome, checking, exec, layout, props, readTextFile, run, settings, setShared, shared, terminals, theme } from "herdr";
import { isOpen, isMaximized, restore, toggle, toggleMaximized, MAXIMIZED } from "./panel.js";
import { agentCount, ageText, cards, fit, machinesOf, problems } from "./browsers.js";

const data = () => `${appHome()}/data/playwright-live`;
const findPanel = node => node?.id === "panel" ? node : (node?.children ?? []).map(findPanel).find(Boolean);

export default class PlaywrightLive extends View {
  init(_props, cx) {
    this.part = props()?.part;
    this.state = null;
    if (checking()) return;
    if (this.part === "button") {
      this.count = 0;
      let tick = 0;
      const panels = shared("workspace.panels") ?? ["files", "changes"];
      if (!panels.includes("playwright-live")) setShared("workspace.panels", [...panels, "playwright-live"]);
      // If something else closes the panel while it's maximized, put back what it covered.
      cx.timer.every(1000, cx => {
        const l = layout();
        if (findPanel(l)?.hidden && shared(MAXIMIZED) && !isMaximized(l)) { restore(l, run, shared(MAXIMIZED)); setShared(MAXIMIZED, null); }
        // The button keeps the relay going, so the count is right while the panel is closed.
        if (tick++ % 3 === 0) cx.spawn(async () => { await this.want(); await this.ensureRelay(); });
        if (tick % 2 === 0) cx.spawn(async () => {
          let count = 0;
          try { count = agentCount(JSON.parse(await readTextFile(`${data()}/state.json`))); } catch {}
          if (count !== this.count) { this.count = count; cx.notify(); }
        });
      });
      return;
    }
    let tick = 0;
    cx.timer.every(1000, cx => {
      if (!isOpen(layout())) return;
      if (tick++ % 3 === 0) cx.spawn(async () => { await this.want(); await this.ensureRelay(); });
      cx.spawn(async () => {
        try { this.state = JSON.parse(await readTextFile(`${data()}/state.json`)); } catch { this.state = null; }
        cx.notify();
      });
    });
  }

  // Tells the relay which machines to watch, whether to take pictures (the panel is open), and that Herdr is still running.
  async want() {
    const wanted = JSON.stringify({ at: Date.now(), machines: machinesOf(terminals()), pictures: isOpen(layout()) });
    await exec("sh", ["-c", 'mkdir -p "$1" && printf "%s" "$2" > "$1/wanted.tmp" && mv "$1/wanted.tmp" "$1/wanted.json"', "sh", data(), wanted]).catch(() => {});
  }

  async ensureRelay() {
    if (this.starting || terminals().some(t => t.labels?.["playwright-live.relay"])) return;
    this.starting = true;
    try {
      await exec("hc", ["run", "--bg", "--json", "--no-parent", "--no-notify", "--label", "playwright-live.relay=1", "--", "node", `${appHome()}/mods/playwright-live/watch/relay.js`, appHome()]);
    } finally { setTimeout(() => { this.starting = false; }, 5000); }
  }

  render(cx) {
    const t = theme();
    return this.part === "button" ? this.renderButton(t) : this.renderPanel(t, cx);
  }

  // Matches the Files and Changes buttons in Herdr's tab row.
  renderButton(t) {
    const on = isOpen(layout());
    return h_flex().size_full().items_center().bg(t.chrome).border_b(1).border_color(t.border)
      .child(h_flex().id("panel-playwright-live").h(26).px(8).gap(5).flex_none().items_center().rounded(6)
        .text_size(12).bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover)).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click(() => { const closing = isOpen(layout()); toggle(layout(), run, shared(MAXIMIZED)); if (closing) setShared(MAXIMIZED, null); })
        .tooltip(this.count ? `${this.count === 1 ? "1 agent is" : `${this.count} agents are`} using a browser` : "No agent is using a browser")
        .child(svg("mods/playwright-live/monitor.svg").size(14)).child("Playwright Live")
        .when(this.count > 0, el => el.child(div().flex_none().min_w(16).h(16).px(4).rounded(8).bg(t.working).text_color(t.background)
          .text_size(10).font_semibold().flex().items_center().justify_center().child(String(this.count)))));
  }

  renderPanel(t, cx) {
    const list = cards(this.state, terminals()), maximized = isMaximized(layout());
    const focused = list.find(c => c.key === this.focus);
    const shown = focused ? [focused] : list;
    return v_flex().id("playwright-live").size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border).text_color(t.foreground).text_size(13)
      .child(h_flex().id("browsers-header").h(54).flex_none().px(14).gap(8).items_center().border_b(1).border_color(t.border)
        .tooltip(maximized ? "Double-click to make it smaller again" : "Double-click to fill the window")
        .on_mouse_down("left", (e, _cx) => { if (e.click_count === 2) toggleMaximized(layout(), run, shared, setShared); })
        .child(v_flex().flex_1().min_w(0).gap(1)
          .child(div().font_semibold().child("Playwright Live"))
          .child(div().text_size(11).text_color(t.dim).child(list.length === 1 ? "1 agent's browser" : `${list.length} agents' browsers`)))
        .when(Boolean(focused), el => el.child(div().id("browsers-all").flex_none().px(8).py(3).rounded(6).text_size(12).cursor_pointer().text_color(t.muted)
          .hover(s => s.bg(t.hover)).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
          .on_click((_e, cx) => { this.focus = null; cx.notify(); }).child("Show all"))))
      .children(problems(this.state).map(p => div().flex_none().px(14).py(8).text_size(12).text_color(t.blocked).child(`${p.machine}: ${p.error}`)))
      .child(v_flex().id("browsers-list").flex_1().min_h(0).overflow_y_scrollbar().p(10).gap(10)
        // Sizes come in screen pixels; elements are sized before Herdr's zoom.
        .on_size_change((size, cx) => {
          const zoom = settings().zoom || 1, room = { width: size.width / zoom, height: size.height / zoom };
          if (room.width !== this.room?.width || room.height !== this.room?.height) { this.room = room; cx.notify(); }
        })
        .when(!list.length, el => el.child(v_flex().p(8).gap(6).text_size(12).text_color(t.dim)
          .child(div().child(this.state ? "No agent is using a browser right now." : "Looking for browsers…"))
          .child(div().child("Browsers show here while an agent uses Playwright. A browser started before Playwright was set up to be watched won't show: see the mod's README."))))
        .children(shown.map(c => this.card(c, t, Boolean(focused) || maximized))));
  }

  // Scaled to the panel's width; one shown alone also fits its height.
  picture(c, t, big) {
    const room = this.room ?? { width: 360, height: 600 };
    const { width, height } = fit(c.size, room.width - 38, big ? room.height - 90 : 420);
    // Placed the way the image viewer places its pictures: in a flex row it keeps its own size.
    return h_flex().w_full().justify_center().child(div().relative().flex_none().w(width).h(height).rounded(6).overflow_hidden().bg(t.canvas)
      .child(image(`data/playwright-live/frames/${c.frame}`).absolute().left(0).top(0).w(width).h(height)));
  }

  card(c, t, big) {
    const live = c.age != null && c.age <= 2;
    return v_flex().id(`browser-${c.key}`).flex_none().gap(6).p(8).rounded(8).border_1().border_color(t.border).bg(t.surface).cursor_pointer()
      .hover(s => s.border_color(t.input)).tooltip(this.focus ? "Click to show all browsers" : "Click to show only this one")
      .on_click((_e, cx) => { this.focus = this.focus === c.key ? null : c.key; cx.notify(); })
      .child(h_flex().gap(6).items_center()
        .child(div().size(7).rounded(4).flex_none().bg(live ? t.working : t.idle))
        .child(div().flex_1().min_w(0).truncate().font_semibold().child(c.name))
        .child(div().flex_none().text_size(11).text_color(t.dim).child([c.machine === "local" ? "This computer" : c.machine, ageText(c.age), c.tabs > 1 ? `${c.tabs} tabs` : ""].filter(Boolean).join(" · "))))
      .child(div().truncate().text_size(11).text_color(t.muted).child(c.url || "No page open"))
      .child(c.frame
        ? this.picture(c, t, big)
        : div().w_full().h(80).rounded(6).bg(t.canvas).flex().items_center().justify_center().text_size(12).text_color(t.dim).child(c.error ? `Can't see it: ${c.error}` : "Waiting for a picture…"));
  }
}
