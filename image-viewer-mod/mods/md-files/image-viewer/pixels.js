const MARGIN = 12;
const MAX_SCALE = 32;

// Reads the BMP files sips writes: 24 or 32 bits per pixel, uncompressed.
export function readBmp(bytes) {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const rows = view.getInt32(22, true), depth = view.getUint16(28, true) / 8;
  const width = view.getInt32(18, true), height = Math.abs(rows);
  const start = view.getUint32(10, true), stride = Math.ceil(width * depth / 4) * 4;
  return {
    width, height,
    color(x, y) {
      if (x < 0 || y < 0 || x >= width || y >= height) return null;
      const at = start + (rows < 0 ? y : height - 1 - y) * stride + x * depth;
      return hex(bytes[at + 2], bytes[at + 1], bytes[at], depth === 4 ? bytes[at + 3] : 255);
    },
  };
}

function hex(r, g, b, a) {
  if (a === 0) return "transparent";
  return "#" + (a === 255 ? [r, g, b] : [r, g, b, a]).map(n => n.toString(16).padStart(2, "0")).join("").toUpperCase();
}

export function fit(image, view) {
  const scale = Math.min(1, Math.max(1, view.width - 2 * MARGIN) / image.width, Math.max(1, view.height - 2 * MARGIN) / image.height);
  return place({ scale, x: 0, y: 0 }, image, view);
}

// Centers the image where it is smaller than the view, and keeps it covering the view where it is larger.
function place({ scale, x, y }, image, view) {
  const along = (at, size, room) => size <= room ? (room - size) / 2 : Math.min(0, Math.max(room - size, at));
  return { scale, x: along(x, image.width * scale, view.width), y: along(y, image.height * scale, view.height) };
}

// Null means back to the fitted size.
export function zoom(from, factor, point, image, view) {
  const scale = Math.min(MAX_SCALE, from.scale * factor);
  if (scale <= fit(image, view).scale) return null;
  const ratio = scale / from.scale;
  return place({ scale, x: point.x - (point.x - from.x) * ratio, y: point.y - (point.y - from.y) * ratio }, image, view);
}

export function move(from, delta, image, view) {
  return place({ scale: from.scale, x: from.x + delta.x, y: from.y + delta.y }, image, view);
}

export function pixelAt(point, at) {
  return { x: Math.floor((point.x - at.x) / at.scale), y: Math.floor((point.y - at.y) / at.scale) };
}
