import { test } from "node:test";
import assert from "node:assert/strict";
import { readBmp, fit, zoom, move, pixelAt } from "../mods/md-files/image-viewer/pixels.js";

function bmp(width, height, depth, rows) {
  const stride = Math.ceil(width * depth / 4) * 4, bytes = new Uint8Array(54 + stride * Math.abs(height));
  const view = new DataView(bytes.buffer);
  view.setUint32(10, 54, true);
  view.setInt32(18, width, true);
  view.setInt32(22, height, true);
  view.setUint16(28, depth * 8, true);
  rows.forEach((row, y) => bytes.set(row, 54 + y * stride));
  return bytes;
}

const RED = [0, 0, 255], BLUE = [255, 0, 0], GREEN = [0, 255, 0];

test("reads the color of a pixel when rows run top to bottom", () => {
  const image = readBmp(bmp(1, -2, 3, [RED, BLUE]));
  assert.deepEqual([image.color(0, 0), image.color(0, 1)], ["#FF0000", "#0000FF"]);
});

test("reads the color of a pixel when rows run bottom to top", () => {
  const image = readBmp(bmp(1, 2, 3, [RED, BLUE]));
  assert.deepEqual([image.color(0, 0), image.color(0, 1)], ["#0000FF", "#FF0000"]);
});

test("skips the padding at the end of each row", () => {
  const image = readBmp(bmp(3, -2, 3, [[...RED, ...RED, ...RED], [...GREEN, ...BLUE, ...RED]]));
  assert.deepEqual([image.color(0, 1), image.color(1, 1)], ["#00FF00", "#0000FF"]);
});

test("shows transparency, and nothing outside the image", () => {
  const image = readBmp(bmp(2, -1, 4, [[50, 100, 200, 128, 0, 0, 0, 0]]));
  assert.deepEqual([image.color(0, 0), image.color(1, 0), image.color(2, 0), image.color(-1, 0)], ["#C8643280", "transparent", null, null]);
});

const image = { width: 1000, height: 500 }, view = { width: 424, height: 624 };

test("fits a large image inside the view and leaves a small one at its own size", () => {
  assert.deepEqual(fit(image, view), { scale: 0.4, x: 12, y: 212 });
  assert.deepEqual(fit({ width: 24, height: 24 }, view), { scale: 1, x: 200, y: 300 });
});

test("zooming keeps the pixel under the pointer where it is", () => {
  const point = { x: 200, y: 310 }, before = zoom(fit(image, view), 4, point, image, view);
  const after = zoom(before, 2, point, image, view);
  assert.deepEqual(pixelAt(point, after), pixelAt(point, before));
});

test("zooming out stops at the fitted size", () => {
  assert.equal(zoom({ scale: 1, x: 0, y: 0 }, 0.1, { x: 0, y: 0 }, image, view), null);
});

test("an image can't be scrolled out of view", () => {
  const at = { scale: 2, x: -100, y: -100 };
  assert.deepEqual(move(at, { x: 900, y: 900 }, image, view), { scale: 2, x: 0, y: 0 });
  assert.deepEqual(move(at, { x: -9000, y: -9000 }, image, view), { scale: 2, x: -1576, y: -376 });
});
