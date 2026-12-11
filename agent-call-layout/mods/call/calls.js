// Starting and ending calls and meetings. Each one is a terminal on this Mac running
// voice/agent-call.js, shown in a floating window. Only one at a time.
import { terminals, panes, spaces, layout, exec, appHome, shared, setShared, openOverlay, closeOverlay, run } from 'herdr';

// The one in progress: { terminal, target, mode, template, title, leaving, overlay } in shared state,
// so every part of the layout sees it. target is the agent's address for a 1:1 call about an agent.
export const CALL = 'call.active';
export const active = () => {
  const c = shared(CALL);
  return c && terminals().some(t => t.address === c.terminal && t.state === 'live') ? c : null;
};
const labelOf = (c, key) => terminals().find(t => t.address === c?.terminal)?.labels?.[key];
export const mutedNow = c => labelOf(c, 'call.muted') === '1';
export const savingNow = c => labelOf(c, 'call.state') === 'saving';

const script = () => `${appHome()}/mods/call/voice/agent-call.js`;

export function openWindow(call, big = false) {
  return openOverlay({ kind: 'window', key: 'agent-call', width: big ? 760 : 620, height: big ? 520 : 420, layout: { type: 'column', children: [
    { type: 'block', size: { px: 34 }, content: { mod: 'call', props: { role: 'callbar', terminal: call.terminal, mode: call.mode ?? 'voice', title: call.title } } },
    { type: 'block', content: { terminal: call.terminal } },
  ] } });
}

async function launch(args, label) {
  const result = await exec('hc', ['run', '--bg', '--json', '--no-parent', '--no-notify', '--label', label, '--', 'node', script(), ...args]);
  return result.code === 0 ? JSON.parse(result.stdout).address : null;
}

// A 1:1 voice call about an agent (a click on its tile).
export async function startCall(a) {
  const now = active();
  if (now?.target === a.address) { setShared(CALL, { ...now, overlay: openWindow(now) }); return; }
  if (now) await endCall();
  run('agent.focus', { terminal: a.address });   // its screens become the shared screens
  const terminal = await launch([a.address], `call.for=${a.address}`);
  if (!terminal) return;
  const call = { terminal, target: a.address, mode: 'voice', template: '1:1', startedAt: Date.now(), title: `${a.program.name} · ${a.space_name} / ${a.tab_name}` };
  setShared(CALL, { ...call, overlay: openWindow(call) });
}

const pad = n => String(n).padStart(2, '0');
// The meeting's Scratch Pad note, named as the design has it: "Meeting · <date> <template>".
export const noteNameFor = (name, d = new Date()) =>
  `Meeting · ${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}-${pad(d.getMinutes())} ${name}`.replace(/[:/\\]/g, '-');

// Waits (up to ms) until test() gives something.
async function waitFor(cx, test, ms = 5000) {
  for (let t = 0; t < ms; t += 150) { const v = test(); if (v) return v; await cx.sleep(150); }
  return null;
}

// The Scratch Pad side panel: the layout's "panel" column, showing its "scratchpad" child (the same
// ids as the Scratch Pad mod uses, so its own button works with it too).
function findNode(node, id) {
  if (node?.id === id) return node;
  for (const child of node?.children ?? []) { const f = findNode(child, id); if (f) return f; }
  return null;
}
export const notesOpen = () => { const l = layout(), p = findNode(l, 'panel'); return Boolean(p) && !p.hidden && findNode(l, 'panel-body')?.active === 'scratchpad'; };
export function showNotes(note = null) {
  if (!findNode(layout(), 'panel')) return;
  run('layout.select', { stack: 'panel-body', child: 'scratchpad' });
  run('layout.show', { id: 'panel' });
  if (note) setShared('scratchpad.open', { name: note, at: Date.now() });
}
export const toggleNotes = () => notesOpen() ? run('layout.hide', { id: 'panel' }) : showNotes();

// Where you were before a meeting, to go back to when it ends.
function here() {
  const s = spaces().find(s => s.active);
  return s ? { space: s.id, tab: s.tabs?.find(t => t.active)?.id ?? null } : null;
}

// A meeting from a template (the Meetings menu). spec: { folder, name, voice, repos: [names], llms: [ids] }.
// Its chat gets a tab of its own on this Mac, so the Call layout's main screen shows it, and its
// Scratch Pad note opens in the side panel. cx: the caller's async context, for waiting.
export async function startMeeting(spec, cx) {
  if (active()) await endCall();
  const note = noteNameFor(spec.name);
  const args = ['--template', spec.folder, ...spec.repos.flatMap(r => ['--repo', r]), ...spec.llms.flatMap(l => ['--llm', l]), spec.voice ? '--voice' : '--chat', '--note', note];
  const terminal = await launch(args, `call.template=${spec.folder}`);
  if (!terminal) return;
  const call = { terminal, target: null, mode: spec.voice ? 'voice' : 'chat', template: spec.name, note, origin: here(), startedAt: Date.now(), title: [spec.name, spec.repos.join(', ')].filter(Boolean).join(' · ') };
  setShared(CALL, call);   // Leave works from here on
  const local = spaces().find(s => !s.machine && s.active) ?? spaces().find(s => !s.machine);
  if (local && !local.active) run('space.select', { id: local.id });
  // The app learns about the new terminal a moment after it starts.
  if (!await waitFor(cx, () => terminals().some(t => t.address === terminal))) return;
  run('terminal.keep', { terminal, place: 'tab' });
  const pane = await waitFor(cx, () => panes().find(p => p.terminal === terminal));
  if (!pane) return;
  run('tab.rename', { id: pane.tab, name: spec.name });
  run('pane.focus', { pane: pane.pane });   // typing goes to the chat
  setShared(CALL, { ...call, tab: pane.tab });
  // The note is made by the meeting as it starts; the Scratch Pad shows it once it's there.
  await cx.sleep(1200);
  showNotes(note);
}

// Once a meeting's program has ended: its tab closes and you're back where you were before it,
// with its notes still open beside you.
export function finish() {
  const c = shared(CALL);
  if (!c || active()) return;
  // Just started: the app lists a new terminal a moment after it starts.
  if (!terminals().some(t => t.address === c.terminal) && Date.now() - (c.startedAt ?? 0) < 15000) return;
  if (c.overlay) closeOverlay(c.overlay);
  if (c.tab && panes().some(p => p.tab === c.tab) && panes().filter(p => p.tab === c.tab).every(p => !p.terminal || p.terminal === c.terminal)) run('tab.close', { id: c.tab, confirmed: true });
  if (c.origin?.space && spaces().some(s => s.id === c.origin.space)) {
    run('space.select', { id: c.origin.space });
    if (c.origin.tab) run('tab.select', { id: c.origin.tab });
  }
  if (c.note) showNotes(c.note);
  setShared(CALL, null);
}

// The Chat button: back to the meeting's chat, or the 1:1 call's window.
export function showChat() {
  const c = active();
  if (!c) return;
  if (c.tab) { run('tab.select', { id: c.tab }); run('pane.focus', { terminal: c.terminal }); return; }
  setShared(CALL, { ...c, overlay: openWindow(c) });
}

// A call this mod lost track of (its window closed early, or the mod reloaded) is picked up again
// from its terminal's labels, so Leave and the tiles still work.
export function adopt() {
  if (active()) return;
  const t = terminals().find(t => t.state === 'live' && (t.labels?.['call.template'] || t.labels?.['call.for']));
  if (!t) return;
  const argv = t.argv ?? [];
  const folder = t.labels['call.template'];
  const tab = panes().find(p => p.terminal === t.address)?.tab ?? null;
  setShared(CALL, { terminal: t.address, target: t.labels['call.for'] ?? null, mode: argv.includes('--chat') ? 'chat' : 'voice',
    template: folder ?? '1:1', title: folder ?? 'Call', tab, startedAt: shared(CALL)?.terminal === t.address ? shared(CALL).startedAt : null });
}

// Who's in it and who has the floor, from the meeting's labels: { people: ['grok', 'claude', …], speaking }.
export function floor(c) {
  const labels = terminals().find(t => t.address === c?.terminal)?.labels ?? {};
  const list = (k) => (labels[k] ?? '').split(',').filter(Boolean);
  // The last reaction: "👍|claude|1765000000000" -> { emoji, who, at }.
  const [emoji, who, at] = (labels['call.reaction'] ?? '').split('|');
  const reaction = emoji ? { emoji, who, at: Number(at) || 0 } : null;
  return { people: list('call.people').length ? list('call.people') : ['grok'], agents: list('call.agents'), speaking: labels['call.speaking'] ?? '', reaction };
}

// Leave: ctrl+c lets it save (and write its summary) and close itself, its window with it.
// Pressing Leave again while it's still going ends it at once.
export async function endCall() {
  const c = shared(CALL);
  if (!c) return;
  if (!active()) return finish();
  if (c.leaving) {
    setShared(CALL, null);
    if (c.overlay) closeOverlay(c.overlay);
    await exec('hc', ['kill', c.terminal]).catch(() => {});
    return;
  }
  setShared(CALL, { ...c, leaving: true });
  await exec('hc', ['keys', c.terminal, 'ctrl+c']).catch(() => {});
}

export const toggleMute = () => { const c = active(); if (c && c.mode === 'voice') exec('hc', ['keys', c.terminal, 'm']).catch(() => {}); };
