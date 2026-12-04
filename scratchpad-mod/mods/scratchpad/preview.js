import { div, image } from "gpui-kit";
import { v_flex, TextView } from "gpui-base";
import { appHome, exec, readTextFile, settings, writeTextFile } from "herdr";
import { colorsFor, frontMatterAsCode, renderToFile, splitMermaid } from "./mermaid.js";

// Herdr's own interface font has no bold, so headings and bold text would look plain.
const FONT = "Helvetica Neue";
const SMALLEST = 0.6;
const PADDING = 14;

// A note shown as formatted Markdown, with its Mermaid diagrams drawn.
export class Preview {
  parts = [];

  prepare(text, colors, cx) {
    const before = this.parts;
    this.parts = splitMermaid(frontMatterAsCode(text));
    const diagrams = this.parts.filter(part => part.kind === "mermaid");
    for (const part of diagrams) part.diagram = before.find(old => old.kind === "mermaid" && old.text === part.text)?.diagram;
    if (diagrams.length) cx.spawn(async cx => {
      for (const part of diagrams) {
        try { part.diagram = await renderToFile(part.text, { appHome: appHome(), dir: "data/scratchpad", colors, exec, writeTextFile, readTextFile }); }
        catch (error) {
          const message = String(error?.message ?? error);
          // The Markdown mod has the program that draws them.
          part.diagram = { error: /module/i.test(message) ? "diagrams need the Markdown mod and Node" : message };
        }
        cx.notify();
      }
    });
  }

  render(text, cx, t) {
    const colors = colorsFor(t), shown = JSON.stringify([text, colors]);
    if (shown !== this.shown) {
      this.shown = shown;
      this.prepare(text, colors, cx);
    }
    return v_flex().id("note-preview").flex_1().min_h(0).overflow_y_scrollbar().px(PADDING).py(12).gap(10).font_family(FONT)
      .on_size_change((size, cx) => {
        const width = size.width / (settings().zoom || 1);
        if (width === this.width) return;
        this.width = width;
        cx.notify();
      })
      .children(this.parts.map((part, i) => part.kind === "mermaid" ? this.diagram(part, i, t) : TextView.markdown(`note-text-${i}`, part.text).selectable(true)))
      .when(!this.parts.length, el => el.child(div().text_color(t.dim).child("This note is empty")));
  }

  diagram(part, i, t) {
    const { path, width, height, error } = part.diagram ?? {};
    if (path) {
      const room = Math.max(80, (this.width ?? width + 2 * PADDING) - 2 * PADDING);
      const scale = Math.max(SMALLEST, Math.min(1, room / width));
      return div().id(`note-diagram-${i}`).w_full().flex_none().overflow_x_scroll()
        .child(image(path).flex_none().w(width * scale).h(height * scale));
    }
    return v_flex().id(`note-diagram-${i}`).flex_none().gap(6).p(10).rounded(6).border_1().border_color(t.border)
      .child(div().text_size(11).text_color(t.dim).child(error ? `Can't draw this diagram: ${error}` : "Drawing diagram…"))
      .when(Boolean(error), el => el.child(div().text_size(12).font_family(settings().font_family).text_color(t.muted).child(part.text)));
  }
}
