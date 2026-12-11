import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";

const here = new URL("../", import.meta.url);
const layout = JSON.parse(readFileSync(new URL("layouts/liquid-glass.json", here)));
const theme = JSON.parse(readFileSync(new URL("themes/liquid-glass.json", here)));

// The brightest color in backgrounds/liquid-glass.jpg, an orange streak.
const BRIGHTEST_BACKGROUND = "#f2ba49";
const HERDR_MODS = ["sheet-side", "sheet-tabs", "sheet-pane", "files", "changes"];

function nodes(node) {
  return [node, ...(node.children ?? []).flatMap(nodes)];
}

function rgba(hex) {
  const n = hex.slice(1);
  const alpha = n.length === 8 ? parseInt(n.slice(6), 16) / 255 : 1;
  return [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16)).concat(alpha);
}

function over(top, bottom) {
  const [r, g, b, a] = rgba(top), under = rgba(bottom);
  return [r, g, b].map((c, i) => c * a + under[i] * (1 - a));
}

function luminance(rgb) {
  const [r, g, b] = rgb.map((c) => {
    c /= 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

function contrast(a, b) {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

test("everything the layout points to comes with it", () => {
  assert.ok(existsSync(new URL(layout.background.image, here)), layout.background.image);
  assert.ok(existsSync(new URL(layout.preview, here)), layout.preview);
  assert.ok(existsSync(new URL(`themes/${layout.theme}.json`, here)), layout.theme);
});

test("it needs no mods besides the ones Herdr ships", () => {
  const used = new Set();
  for (const node of nodes(layout)) {
    const content = node.content ?? {};
    if (content.mod) used.add(content.mod);
    if (content.pane?.header?.content?.mod) used.add(content.pane.header.content.mod);
  }
  assert.deepEqual([...used].filter((mod) => !HERDR_MODS.includes(mod)), []);
});

test("the terminal theme has all 16 colors, written the way Herdr reads them", () => {
  assert.equal(theme.ansi.length, 16);
  for (const color of [theme.background, theme.foreground, theme.selection, theme.cursor, ...theme.ansi]) {
    assert.match(color, /^#[0-9a-f]{6}$/i);
  }
});

test("grey text stays readable on the glass, even over the brightest part of the swirl", () => {
  const glass = nodes(layout).find((node) => node.id === "sidebar").background;
  const behind = over(glass, BRIGHTEST_BACKGROUND);
  for (const name of ["dim", "muted"]) {
    const ratio = contrast(rgba(layout.colors[name]).slice(0, 3), behind);
    assert.ok(ratio >= 4.5, `${name} is ${ratio.toFixed(2)}:1`);
  }
});

test("the side panels are as dark as the sidebar", () => {
  const byId = Object.fromEntries(nodes(layout).map((node) => [node.id, node]));
  assert.equal(byId.panel.background, byId.sidebar.background);
  assert.equal(byId.tabs.background, byId.sidebar.background);
});
