// What the panel shows, worked out from Herdr's terminals and the relay's state.json. No Herdr imports,
// so Node can test it.
export const LOCAL = "local";

// The machines with terminals: "devbox" for devbox/t3j, and "local" for this computer's.
export const machinesOf = terminals => [...new Set(terminals.map(t => t.address.includes("/") ? t.address.split("/")[0] : LOCAL))].sort();

// One card per browser, newest picture first within each machine, named after the agent that runs it.
export function cards(state, terminals, now = Date.now()) {
  const out = [];
  for (const [machine, m] of Object.entries(state?.machines ?? {})) {
    for (const b of m.browsers ?? []) {
      const address = b.terminal ? (machine === LOCAL ? b.terminal : `${machine}/${b.terminal}`) : null;
      const t = address && terminals.find(x => x.address === address);
      const name = t?.name || t?.title || t?.program?.name || t?.agent || (address ?? "Unknown agent");
      out.push({ key: `${machine}-${b.pid}`, machine, address, name, where: t?.where ?? "", url: b.url ?? "", title: b.title ?? "",
        tabs: b.tabs ?? 0, frame: b.frame, size: b.size ?? null, error: b.error ?? null, age: b.frameAt ? Math.max(0, Math.round((now - b.frameAt) / 1000)) : null });
    }
  }
  return out;
}

// Machines the relay couldn't reach, or whose watcher stopped: [{ machine, error }].
export const problems = state => Object.entries(state?.machines ?? {}).filter(([, m]) => !m.ok && m.error).map(([machine, m]) => ({ machine, error: m.error }));

// The picture's size on screen: as wide as there is room for, no taller than tall, keeping its shape.
export function fit(size, room, tall) {
  const ratio = size?.width ? size.height / size.width : 9 / 16;
  let width = Math.max(40, room), height = width * ratio;
  if (height > tall) { height = Math.max(40, tall); width = height / ratio; }
  return { width: Math.round(width), height: Math.round(height) };
}

// "live", "3s ago", "2m ago": how old the picture is.
export const ageText = s => s == null ? "no picture yet" : s <= 2 ? "live" : s < 60 ? `${s}s ago` : `${Math.round(s / 60)}m ago`;

// How many agents have a browser open: one per terminal, or per browser when its terminal isn't known.
export function agentCount(state) {
  const agents = new Set();
  for (const [machine, m] of Object.entries(state?.machines ?? {}))
    for (const b of m.browsers ?? []) agents.add(b.terminal ? `${machine}/${b.terminal}` : `${machine}-${b.pid}`);
  return agents.size;
}
