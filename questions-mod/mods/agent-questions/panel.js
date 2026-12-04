function find(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) {
    const found = find(child, id);
    if (found) return found;
  }
  return null;
}

export function isOpen(layout) {
  const panel = find(layout, "panel");
  return Boolean(panel) && !panel.hidden && find(layout, "panel-body")?.active === "agent-questions";
}

export function toggle(layout, run) {
  if (isOpen(layout)) return run("layout.hide", { id: "panel" });
  run("layout.select", { stack: "panel-body", child: "agent-questions" });
  run("layout.show", { id: "panel" });
}
