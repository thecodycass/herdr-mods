// Opening and closing the side panel on Playwright Live, and making it fill the space beside it.
// The Scratch Pad and Files+ mods have copies of this, sharing the "panel.maximized" state.
export const MAXIMIZED = "panel.maximized";   // what maximizing hid, and the panel's size before
function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

function parentOf(node, id) {
  for (const child of node?.children ?? []) {
    if (child.id === id) return node;
    const found = parentOf(child, id);
    if (found) return found;
  }
  return null;
}

export function isOpen(layout) {
  const panel = find(layout, "panel");
  return Boolean(panel) && !panel.hidden && find(layout, "panel-body")?.active === "playwright-live";
}

// Maximized: the panel shows and everything beside it in its row is hidden.
export function isMaximized(layout) {
  const panel = find(layout, "panel"), row = parentOf(layout, "panel");
  const others = (row?.children ?? []).filter(child => child !== panel);
  return Boolean(panel) && !panel.hidden && others.length > 0 && others.every(child => child.hidden);
}

// Hides what's beside the panel and lets the panel take its space. Returns what restore needs,
// or null if there's nothing to do. A max on the panel in the layout stops it short of the window.
export function maximize(layout, run) {
  const panel = find(layout, "panel"), row = parentOf(layout, "panel");
  if (!panel || panel.hidden) return null;
  const others = (row?.children ?? []).filter(child => child !== panel && !child.hidden).map(child => child.id);
  if (!others.length) return null;
  const size = panel.size ? { ...panel.size } : null;
  for (const id of others) run("layout.hide", { id });
  run("layout.resize", { id: "panel", weight: 1 });
  return { others, size };
}

// Puts things back as maximize found them. saved is what maximize returned, if it's still known.
export function restore(layout, run, saved) {
  const panel = find(layout, "panel"), row = parentOf(layout, "panel");
  if (!panel || !row) return;
  const others = saved?.others?.length ? saved.others : row.children.filter(child => child !== panel).map(child => child.id);
  for (const id of others) run("layout.show", { id });
  const size = saved?.size?.px ? { px: saved.size.px } : saved?.size?.weight ? { weight: saved.size.weight } : { px: 368 };
  run("layout.resize", { id: "panel", ...size });
}

// Double-clicking a panel's header: maximizes it, or puts it back if it is.
export function toggleMaximized(layout, run, shared, setShared) {
  if (isMaximized(layout)) { restore(layout, run, shared(MAXIMIZED)); setShared(MAXIMIZED, null); return; }
  const saved = maximize(layout, run);
  if (saved) setShared(MAXIMIZED, saved);
}

export function toggle(layout, run, saved) {
  if (isOpen(layout)) {
    if (isMaximized(layout)) restore(layout, run, saved);
    return run("layout.hide", { id: "panel" });
  }
  run("layout.select", { stack: "panel-body", child: "playwright-live" });
  run("layout.show", { id: "panel" });
}
