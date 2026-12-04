import { div, image, svg } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { appHome, exec, settings } from "herdr";
import * as fs from "fs/promises";
import { readBmp, fit, zoom, move, pixelAt } from "./pixels.js";

export const isImage = path => /\.(png|jpe?g|webp|gif|bmp|tiff?|ico|heic|heif|avif)$/i.test(path);

// Herdr only loads images from its own folder, and reloads every mod when a file under mods/ changes.
const COPIES = "data/image-viewer";
// Prints the extension of the copy to show. Herdr draws nothing for image files over 16 MB,
// and a mod can't read a file over 64 MB. At 4000 pixels, any BMP is small enough to read.
const CONVERT = `set -e
under() { [ "$(wc -c < "$2")" -lt "$1" ]; }
mkdir -p "$1"
find "$1" -type f -mtime +1 -delete
source=$3
if [ -n "$4" ]; then
  source=$2.source
  hc exec --on "$4" cat "$3" > "$source"
fi
sips -s format bmp "$source" --out "$2.bmp" >/dev/null
under 67000000 "$2.bmp" || sips -Z 4000 "$2.bmp" >/dev/null
if [ -n "$5" ] && under 16000000 "$source"; then cp "$source" "$2.gif"; echo gif; exit; fi
if under 16000000 "$2.bmp"; then echo bmp; exit; fi
sips -s format png "$2.bmp" --out "$2.png" >/dev/null
if under 16000000 "$2.png"; then echo png; exit; fi
sips -s format jpeg -s formatOptions 90 "$2.bmp" --out "$2.jpg" >/dev/null
echo jpg`;

export class OpenImage {
  constructor(file, cx) {
    this.file = file;
    this.copy = `${COPIES}/${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
    cx.spawn(async cx => {
      try { await this.load(); }
      catch (error) { this.error = `Cannot show this image: ${error?.message ?? error}`; }
      if (this.closed) this.remove();
      else cx.notify();
    });
  }

  async load() {
    const copy = `${appHome()}/${this.copy}`;
    const result = await exec("sh", ["-c", CONVERT, "image", `${appHome()}/${COPIES}`, copy, this.file.path, this.file.on ?? "", /\.gif$/i.test(this.file.path) ? "gif" : ""], { timeout: 120000 });
    if (result.code !== 0) throw new Error(result.stderr.trim() || "it could not be read");
    this.shown = `${this.copy}.${result.stdout.trim()}`;
    this.image = readBmp(await fs.readFile(`${copy}.bmp`));
  }

  keep() {}

  close() {
    this.closed = true;
    this.remove();
  }

  remove() {
    exec("sh", ["-c", 'rm -f "$1".*', "image", `${appHome()}/${this.copy}`]).catch(() => {});
  }

  get at() { return this.zoomed ?? fit(this.image, this.view); }

  point(event) {
    const scale = settings().zoom || 1;
    return event.local_position && { x: event.local_position.x / scale, y: event.local_position.y / scale };
  }

  pinch(delta, point, cx) {
    if (!point) return;
    this.zoomed = zoom(this.at, 1 + delta, point, this.image, this.view);
    cx.notify();
  }

  scroll(delta, cx) {
    if (!this.zoomed) return;
    const scale = settings().zoom || 1;
    this.zoomed = move(this.zoomed, { x: delta.x / scale, y: delta.y / scale }, this.image, this.view);
    cx.notify();
  }

  look(point, cx) {
    if (!this.picking || this.held || !point) return;
    const pixel = pixelAt(point, this.at), color = this.image.color(pixel.x, pixel.y);
    if (color === this.color) return;
    this.color = color;
    cx.notify();
  }

  hold(point, cx) {
    if (!this.picking || !point) return;
    const pixel = pixelAt(point, this.at);
    this.color = this.image.color(pixel.x, pixel.y);
    this.held = this.color ? pixel : null;
    this.copied = false;
    cx.notify();
  }

  togglePicker(cx) {
    this.picking = !this.picking;
    this.color = this.held = null;
    this.copied = false;
    cx.notify();
  }

  copyColor(cx) {
    cx.write_to_clipboard(this.color);
    this.copied = true;
    cx.notify();
  }

  tools(t) {
    if (!this.image || !this.view) return [];
    return [
      div().id("image-fit").flex_none().px(6).py(3).rounded(5).text_size(11).text_color(t.muted).cursor_pointer().hover(s => s.bg(t.hover)).tooltip("Fit to panel")
        .on_click((_e, cx) => { this.zoomed = null; cx.notify(); }).child(`${Math.round(this.at.scale * 100)}%`),
      div().id("image-picker").flex_none().p(5).rounded(6).cursor_pointer().tooltip("Pick a color")
        .when(Boolean(this.picking), el => el.bg(t.selected)).when(!this.picking, el => el.hover(s => s.bg(t.hover)))
        .on_click((_e, cx) => this.togglePicker(cx))
        .child(svg("mods/md-files/image-viewer/picker.svg").size(14).text_color(this.picking ? t.foreground : t.muted)),
    ];
  }

  render(_cx, t) {
    if (this.error) return div().p(12).text_color(t.dim).child(this.error);
    if (!this.image) return div().p(12).text_color(t.dim).child("Loading image…");
    return v_flex().flex_1().min_h(0)
      .child(this.canvas())
      .when(Boolean(this.picking), el => el.child(this.colorBar(t)));
  }

  canvas() {
    const at = this.view && this.at;
    return div().id(this.copy).relative().flex_1().min_h(0).w_full().overflow_hidden()
      .on_size_change((size, cx) => {
        const scale = settings().zoom || 1;
        this.view = { width: size.width / scale, height: size.height / scale };
        if (this.zoomed) this.zoomed = zoom(this.zoomed, 1, { x: 0, y: 0 }, this.image, this.view);
        cx.notify();
      })
      .on_pinch((event, cx) => this.pinch(event.delta, this.point(event), cx))
      .on_scroll_wheel((event, cx) => this.scroll(event.delta, cx))
      .on_mouse_move((event, cx) => this.look(this.point(event), cx))
      .on_mouse_down("left", (event, cx) => this.hold(this.point(event), cx))
      .when(Boolean(this.picking), el => el.cursor_crosshair())
      .when(Boolean(at), el => el.child(image(this.shown).absolute().left(at.x).top(at.y)
        .w(this.image.width * at.scale).h(this.image.height * at.scale)))
      .when(Boolean(at && this.held), el => el.child(this.ring(at)));
  }

  ring(at) {
    const x = at.x + (this.held.x + 0.5) * at.scale, y = at.y + (this.held.y + 0.5) * at.scale;
    return div().absolute().left(x - 8).top(y - 8).size(16).rounded(8).border_1().border_color("#000000")
      .child(div().size_full().rounded(7).border_2().border_color("#ffffff"));
  }

  colorBar(t) {
    const solid = this.color && this.color !== "transparent";
    const label = this.color === "transparent" ? "Transparent" : this.color ?? "Click a color in the image";
    return h_flex().h(44).flex_none().px(14).gap(10).items_center().border_t(1).border_color(t.border)
      .when(Boolean(solid), el => el.child(div().size(22).flex_none().rounded(6).border_1().border_color(t.border).bg(this.color)))
      .child(div().flex_1().min_w(0).truncate().text_color(solid ? t.foreground : t.dim).child(label))
      .when(Boolean(solid && this.held), el => el.child(div().id("image-copy").flex_none().px(10).py(4).rounded(6).text_size(12).cursor_pointer()
        .bg(t.solid).text_color(t.solid_foreground).on_click((_e, cx) => this.copyColor(cx)).child(this.copied ? "Copied" : "Copy")));
  }
}
