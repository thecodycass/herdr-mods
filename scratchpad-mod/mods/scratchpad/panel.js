// Opening and closing the side panel on the notes, and making it fill the space beside it.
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
  return Boolean(panel) && !panel.hidden && find(layout, "panel-body")?.active === "scratchpad";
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

export function toggle(layout, run, saved) {
  if (isOpen(layout)) {
    if (isMaximized(layout)) restore(layout, run, saved);
    return run("layout.hide", { id: "panel" });
  }
  run("layout.select", { stack: "panel-body", child: "scratchpad" });
  run("layout.show", { id: "panel" });
}
