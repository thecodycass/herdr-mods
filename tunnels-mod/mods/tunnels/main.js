import { View, div, svg } from "gpui-kit";
import { v_flex, h_flex, Input, InputState, Popup } from "gpui-base";
import { checking, exec, props, terminals, theme, window } from "herdr";
import { answers, connect, disconnect, list, readCommand } from "./tunnels.js";

const places = (target, forwards) => forwards.map(({ port, host, to }) => {
  const machine = target.split("@").pop();
  return `localhost:${port} → ${/^(localhost|127\.0\.0\.1|\[::1\])$/.test(host) ? machine : `${host} through ${machine}`}:${to}`;
});

export default class Tunnels extends View {
  init(_props, cx) {
    this.tunnels = [];
    this.silent = new Set();
    this.command = InputState.new({ placeholder: "Paste an ssh command" });
    this.command.on("change", (_e, cx) => { this.problem = null; cx.notify(); });
    this.command.on("submit", (_e, cx) => this.connect(cx));
    if (checking()) return;
    cx.spawn(async cx => {
      for (;;) {
        if (window()?.visible) await this.look(cx);
        await cx.sleep(5000);
      }
    });
  }

  async look(cx) {
    const before = JSON.stringify([this.tunnels, [...this.silent]]);
    try {
      this.tunnels = await list(exec);
      // Only while the list is open, because it makes a connection to each one.
      if (this.open) {
        const ports = this.tunnels.filter(tunnel => !tunnel.paused).flatMap(tunnel => tunnel.forwards.map(forward => forward.port));
        const answering = await Promise.all(ports.map(port => answers(port, exec)));
        this.silent = new Set(ports.filter((_port, i) => !answering[i]));
      }
    } catch (error) { this.problem = error.message; }
    if (JSON.stringify([this.tunnels, [...this.silent]]) !== before || this.problem) cx.notify();
  }

  // Runs one change at a time, then shows the result.
  change(cx, job) {
    if (this.busy) return;
    this.busy = true;
    this.problem = null;
    cx.notify();
    cx.spawn(async cx => {
      try { await job(); } catch (error) { this.problem = error.message; }
      this.busy = false;
      const problem = this.problem;
      await this.look(cx);
      this.problem = problem;
      cx.notify();
    });
  }

  connect(cx) {
    if (this.command.value().trim()) this.change(cx, async () => {
      await connect(readCommand(this.command.value()), exec);
      this.command.set_value("");
    });
  }

  toggle(open, cx) {
    this.open = open;
    this.problem = null;
    cx.notify();
    if (open) cx.spawn(cx => this.look(cx));
  }

  render(cx) {
    const t = theme(), open = Boolean(this.open), count = this.tunnels.length;
    const trigger = h_flex().id("tunnels-button").h(26).px(8).gap(5).flex_none().items_center().rounded(6)
      .text_size(12).bg(open ? t.selected : t.chrome).text_color(open ? t.foreground : t.muted).hover(s => s.bg(t.hover))
      .on_mouse_down("left", (_e, cx) => { cx.stop_propagation(); this.toggle(!open, cx); })
      .child(svg("mods/tunnels/tunnel.svg").size(14)).child("Tunnels")
      .when(count > 0, el => el.child(div().flex_none().px(5).rounded(5).bg(t.hover).text_size(10.5).font_semibold().child(String(count))));
    // In a bottom bar ({ "place": "bottom" }), the list opens upward.
    const bottom = props()?.place === "bottom";
    return h_flex().size_full().items_center().bg(t.chrome).border_color(t.border).when(!bottom, el => el.border_b(1))
      .child(Popup.new("tunnels-popup", trigger).anchor(bottom ? "bottom_left" : "top_right").when(open, el => el.content(this.renderList(t))));
  }

  renderList(t) {
    const button = (id, label, act) => div().id(id).flex_none().px(8).py(3).rounded(6).text_size(12).cursor_pointer().border_1().border_color(t.border).hover(s => s.bg(t.hover)).on_click(act).child(label);
    return v_flex().id("tunnels-list").w(400).rounded(8).border_1().border_color(t.border).bg(t.popover).shadow_md().text_color(t.foreground).text_size(13)
      .on_mouse_down_out((_e, cx) => this.toggle(false, cx))
      .child(v_flex().p(10).gap(8).border_b(1).border_color(t.border)
        .child(h_flex().gap(8).items_center()
          .child(div().flex_1().min_w(0).rounded(6).border_1().border_color(t.input).px(8).py(4).child(Input.new(this.command)))
          .child(button("tunnel-connect", this.busy ? "Working…" : "Connect", (_e, cx) => this.connect(cx))))
        .children(this.renderPasted(t)))
      .child(v_flex().id("tunnels-open").max_h(420).overflow_y_scrollbar().p(10).gap(12)
        .children(this.tunnels.map(tunnel => this.renderTunnel(tunnel, button, t)))
        .when(!this.tunnels.length, el => el.child(div().text_color(t.dim).child("No tunnels open"))));
  }

  // What the pasted command would open, or why it can't.
  renderPasted(t) {
    const line = (text, color) => div().text_size(12).text_color(color).child(text);
    if (this.problem) return [line(this.problem, t.blocked)];
    if (!this.command.value().trim()) return [];
    try {
      const { target, forwards } = readCommand(this.command.value());
      return places(target, forwards).map(place => line(place, t.muted));
    } catch (error) { return [line(error.message, t.blocked)]; }
  }

  renderTunnel(tunnel, button, t) {
    const { pid, target, forwards, paused } = tunnel;
    const tab = terminals().find(terminal => terminal.pid === tunnel.parent)?.labels?.where;
    const lines = places(target, forwards);
    return h_flex().id(`tunnel-${pid}`).flex_none().gap(8).items_start()
      .child(v_flex().flex_1().min_w(0).gap(4)
        .children(forwards.map(({ port }, i) => {
          const problem = paused ? "Paused" : this.silent.has(port) ? "Nothing is running there" : null;
          return v_flex().child(div().truncate().child(lines[i])).when(Boolean(problem), el => el.child(div().text_size(11).text_color(t.blocked).child(problem)));
        }))
        .when(Boolean(tab), el => el.child(div().truncate().text_size(11).text_color(t.dim).child(`Opened in ${tab}`))))
      .when(!paused, el => el.child(button(`open-${pid}`, "Open", () => exec("open", [`http://localhost:${forwards[0].port}`]))))
      .child(button(`close-${pid}`, "Disconnect", (_e, cx) => this.change(cx, () => disconnect(tunnel, exec))));
  }
}
