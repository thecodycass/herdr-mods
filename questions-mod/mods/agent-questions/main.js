import { View, div, image, svg } from "gpui-kit";
import { v_flex, h_flex, Textarea, TextareaState, TextView } from "gpui-base";
import { agents, appHome, checking, exec, hc, layout, props, readTextFile, run, setShared, shared, spaces, terminals, theme, window } from "herdr";
import { isOpen, toggle } from "./panel.js";

const FOUND = "agent-questions.found", DONE = "agent-questions.done";
const READABLE = ["claude", "codex"];
const STATUS = { working: "Working", blocked: "Needs you", done: "Finished", idle: "Idle" };
const FONT = "Helvetica Neue"; // Herdr's own interface font has no bold.

const machineOf = address => address.includes("/") ? address.split("/")[0] : null;
const keyOf = (address, question) => `${address} ${question.at} ${question.text}`;
const markDone = key => setShared(DONE, [...(shared(DONE) ?? []), key].slice(-500));

function ago(since) {
  const minutes = Math.floor((Date.now() - since) / 60000);
  return minutes < 1 ? "" : minutes < 60 ? ` ${minutes}m` : minutes < 1440 ? ` ${Math.floor(minutes / 60)}h` : ` ${Math.floor(minutes / 1440)}d`;
}

// Agents in Herdr's tabs, and the helpers they started in terminals of their own.
const running = () => terminals().filter(terminal => terminal.state === "live" && terminal.program?.agent && (terminal.parent || terminal.labels?.["herdr.tab"]));

function cards() {
  const found = shared(FOUND)?.agents ?? {}, done = shared(DONE) ?? [], known = agents(), all = spaces();
  return running().map(({ address, name, title, parent, program, labels, status, report }) => {
    const { questions = [], model, context } = found[address] ?? {};
    const agent = known.find(agent => agent.address === address), state = agent?.status ?? status;
    const space = agent?.space_name ?? all.find(space => space.id.endsWith(labels?.["herdr.space"] ?? "none"))?.name;
    const open = questions.filter(question => !done.includes(keyOf(address, question))).reverse();
    // A menu or permission prompt isn't in the saved conversation, but the agent reports it.
    if (state === "blocked") open.unshift({ text: report?.msg?.replace(/^answer: /, "") || "Waiting on a choice in its terminal", menu: true });
    return {
      address, program, parent, state,
      name: agent?.pane_name || name || title || program.name,
      stats: [parent ? "Helper" : space, STATUS[state] && STATUS[state] + (agent?.since ? ago(agent.since) : ""), model?.replace(/^claude-|-\d{8}$/g, ""), context && `${Math.round(context / 1000)}k context`].filter(Boolean).join(" · "),
      questions: open,
    };
  });
}

export default class AgentQuestions extends View {
  init(_props, cx) {
    this.button = props()?.part === "button";
    if (!this.button) {
      this.drafts = {};
      this.reply = TextareaState.new({ placeholder: "Reply", rows: 3 });
      this.reply.on("submit", (event, cx) => {
        if (event.shift) return;
        // Enter has already added a new line by now, even when it's meant to send.
        const { start } = this.reply.selected_range();
        if (this.reply.value()[start - 1] === "\n") {
          this.reply.set_selected_range({ start: start - 1, end: start });
          this.reply.replace("");
        }
        this.send(cx);
      });
      return;
    }
    // The button is always on screen, so it does the looking for both.
    if (checking()) return;
    // Herdr's tab row only reopens the panels in this list when you switch back to a space.
    const panels = shared("workspace.panels") ?? ["files", "changes"];
    if (!panels.includes("agent-questions")) setShared("workspace.panels", [...panels, "agent-questions"]);
    cx.spawn(async cx => {
      for (;;) {
        if (window()?.visible) await this.look();
        await cx.sleep(5000);
      }
    });
  }

  async look() {
    const before = shared(FOUND), found = { agents: {}, unread: [] };
    const addresses = running().filter(terminal => READABLE.includes(terminal.program.key)).map(terminal => terminal.address);
    for (const machine of new Set(addresses.map(machineOf))) {
      const here = addresses.filter(address => machineOf(address) === machine);
      try { Object.assign(found.agents, await this.read(machine, here)); }
      catch {
        found.unread.push(machine ?? "this computer");
        for (const address of here) if (before?.agents?.[address]) found.agents[address] = before.agents[address];
      }
    }
    // Every change redraws the whole window.
    for (const agent of Object.values(found.agents)) if (agent.context) agent.context = Math.round(agent.context / 1000) * 1000;
    if (JSON.stringify(found) !== JSON.stringify(before)) setShared(FOUND, found);
  }

  async read(machine, addresses) {
    const reader = await readTextFile(`${appHome()}/mods/agent-questions/reader.js`);
    const pids = await Promise.all(addresses.map(async address => String(JSON.parse((await hc(["get", address, "--json"])).stdout).foreground.pid)));
    const result = await exec("node", ["--input-type=module", "-e", `${reader}\nconsole.log(JSON.stringify(read(process.argv.slice(1))));`, "--", ...pids], { on: machine });
    if (result.code !== 0) throw new Error(result.stderr);
    return Object.fromEntries(JSON.parse(result.stdout).map((agent, i) => [addresses[i], agent]));
  }

  // Agents with open questions. One you're writing to stays, so a reply can't end up with the next agent.
  tabs(all) {
    return all.filter(({ address, questions }) => questions.length || (address === this.address ? this.reply.value() : this.drafts[address])?.trim());
  }

  open(address) {
    if (this.address) this.drafts[this.address] = this.reply.value();
    this.address = address;
    this.picked = this.problem = null;
    this.reply.set_value(this.drafts[address] ?? "");
  }

  send(cx) {
    const text = this.reply.value().trim(), { address } = this, question = this.question();
    if (!text || this.sending) return;
    this.sending = true;
    this.problem = null;
    cx.notify();
    cx.spawn(async cx => {
      try {
        // It may have moved on since, so say which question this answers.
        const message = question ? `You asked: "${question.text}"\n\n${text}` : text;
        // hc waits up to a minute for something half typed in the agent's own prompt.
        const result = await exec("hc", ["send", address, message], { timeout: 120000 });
        if (result.code !== 0) throw new Error(result.stderr.trim() || result.stdout.trim());
        if (question) markDone(keyOf(address, question));
        this.drafts[address] = "";
        if (this.address === address) {
          this.reply.set_value("");
          this.picked = null;
        }
      } catch (error) { this.problem = `Not sent: ${error?.message ?? error}`; }
      this.sending = false;
      cx.notify();
    });
  }

  // The question being answered: the one picked, or the newest.
  question() {
    const questions = cards().find(card => card.address === this.address)?.questions ?? [];
    return questions.find(question => keyOf(this.address, question) === this.picked) ?? questions[0];
  }

  render(cx) {
    const t = theme(), all = cards();
    if (this.button) return this.renderButton(all, t);
    const tabs = this.tabs(all);
    if (!tabs.some(tab => tab.address === this.address)) this.open(tabs[0]?.address);
    const card = tabs.find(tab => tab.address === this.address);
    return v_flex().id("agent-questions").size_full().min_h(0).rounded(10).overflow_hidden().bg(t.background).border_1().border_color(t.border).text_color(t.foreground).text_size(13)
      .children(card ? [this.renderTabs(tabs, t), ...this.renderAgent(card, t)] : [div().flex_1().p(14).text_color(t.dim).child("No open questions")])
      .children(this.renderMissing(all, t));
  }

  renderButton(all, t) {
    const on = isOpen(layout()), count = all.reduce((sum, card) => sum + card.questions.length, 0);
    return h_flex().size_full().items_center().bg(t.chrome).border_b(1).border_color(t.border)
      .child(h_flex().id("panel-agent-questions").h(26).px(8).gap(5).flex_none().items_center().rounded(6)
        .text_size(12).bg(on ? t.selected : t.chrome).text_color(on ? t.foreground : t.muted)
        .hover(s => s.bg(t.hover)).on_mouse_down("left", (_e, cx) => cx.stop_propagation())
        .on_click(() => toggle(layout(), run))
        .child(svg("mods/agent-questions/question.svg").size(14)).child("Questions").children(this.badge(count, t)));
  }

  badge(count, t) {
    return count ? [div().flex_none().px(5).rounded(5).bg(t.blocked + "26").text_color(t.blocked).text_size(10.5).font_semibold().child(String(count))] : [];
  }

  icon({ icon, tint }, t) {
    return icon ? [tint ? svg(icon).size(14).flex_none().text_color(t.foreground) : image(icon).size(14).flex_none()] : [];
  }

  renderMissing(all, t) {
    const unread = shared(FOUND)?.unread ?? [], others = all.filter(card => !READABLE.includes(card.program.key)).map(card => card.program.name);
    const missing = [...new Set([...unread.map(name => `agents on ${name}`), ...others])];
    return missing.length ? [div().flex_none().px(14).py(8).text_size(11).text_color(t.dim).child(`Can't see questions from ${missing.join(", ")}`)] : [];
  }

  // Tabs wrap onto more rows, so none are out of sight.
  renderTabs(tabs, t) {
    return h_flex().flex_none().flex_wrap().p(8).gap(4).border_b(1).border_color(t.border)
      .children(tabs.map(({ address, name, program, questions }) => {
        const on = address === this.address;
        return h_flex().id(`tab-${address}`).h(28).max_w(200).px(8).gap(6).items_center().rounded(6).text_size(12).cursor_pointer()
          .bg(on ? t.selected : t.background).text_color(on ? t.foreground : t.muted).hover(s => s.bg(t.hover)).tooltip(name)
          .on_click((_e, cx) => { if (!on) this.open(address); cx.notify(); })
          .children(this.icon(program, t)).child(div().min_w(0).truncate().child(name)).children(this.badge(questions.length, t));
      }));
  }

  renderAgent(card, t) {
    const answering = this.question();
    const button = (id, label, act) => div().id(id).flex_none().px(10).py(4).rounded(6).text_size(12).cursor_pointer().border_1().border_color(t.border).hover(s => s.bg(t.hover)).on_click(act).child(label);
    return [
      h_flex().flex_none().px(14).py(8).gap(8).items_center().border_b(1).border_color(t.border)
        .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(t.muted).child(card.stats))
        .child(button("agent-go", "Go to agent", () => run(card.parent ? "terminal.peek" : "pane.focus", { terminal: card.address }))),
      v_flex().id("agent-open-questions").flex_1().min_h(0).overflow_y_scrollbar().p(10).gap(8)
        .children(card.questions.map(question => {
          const key = keyOf(card.address, question), on = key === keyOf(card.address, answering);
          return v_flex().id(`question-${key}`).flex_none().p(10).gap(8).rounded(8).border_1().border_color(on ? t.accent : t.border).cursor_pointer()
            .on_click((_e, cx) => { this.picked = key; cx.notify(); })
            .child(h_flex().gap(8).items_start()
              .child(div().flex_1().min_w(0).font_semibold().child(question.text))
              .when(!question.menu, el => el.child(button(`done-${key}`, "Got it", (_e, cx) => { cx.stop_propagation(); markDone(key); }))))
            .when(on && Boolean(question.message), el => el.child(div().font_family(FONT).text_color(t.muted).child(TextView.markdown(`message-${key}`, question.message).selectable(true))));
        }))
        .when(!card.questions.length, el => el.child(div().p(4).text_color(t.dim).child("No open questions"))),
      v_flex().flex_none().p(10).gap(8).border_t(1).border_color(t.border)
        .when(Boolean(this.problem), el => el.child(div().text_size(12).text_color(t.blocked).child(this.problem)))
        .children(card.state === "blocked"
          ? [div().text_size(12).text_color(t.muted).child("This agent is waiting on a choice in its terminal. Click Go to agent to answer it.")]
          : [
            ...(answering ? [div().truncate().text_size(11).text_color(t.dim).child(`Replying to: ${answering.text}`)] : []),
            div().rounded(6).border_1().border_color(t.input).p(6).child(Textarea.new(this.reply).h(60).text_color(t.foreground)),
            h_flex().justify_end().child(button("agent-send", this.sending ? "Sending…" : "Send", (_e, cx) => this.send(cx))),
          ]),
    ];
  }
}
