// The Meetings menu, the window that starts a meeting, and Settings.
// What's on disk (templates, settings, installed LLMs, repos) comes from voice/setup.js, because a mod
// can't read Documents or check what's installed itself.
import { div, svg } from 'gpui-kit';
import { h_flex, v_flex, InputState, Input, EditorState, Editor, TextView } from 'gpui-base';
import { exec, appHome, props, closeOverlay, openOverlay, settings as appSettings } from 'herdr';
import { startMeeting, active } from './calls.js';

export const C = { bg: '#191b1f', tile: '#292c32', raised: '#25282e', line: '#363940', field: '#202328', dim: '#a9adb6', faint: '#7d828c', text: '#f4f5f7', green: '#49d392', red: '#ef6b73', yellow: '#ffd68b' };
export const icon = (name, size = 22) => svg(`mods/call/${name}.svg`).size(size);

const setup = (...args) => exec('node', [`${appHome()}/mods/call/voice/setup.js`, ...args], { timeout: 20000 });
async function loadSetup() {
  const r = await setup('list');
  if (r.code !== 0) throw new Error((r.stderr || r.stdout || 'setup.js failed').trim().split('\n').pop());
  return JSON.parse(r.stdout);
}
function load(view, cx, then) {
  view.loading = true;
  cx.spawn(async (cx) => {
    try { view.data = await loadSetup(); view.error = null; then?.(view.data); }
    catch (e) { view.error = String(e?.message ?? e); }
    view.loading = false;
    cx.notify();
  });
}

const stop = (_e, cx) => cx.stop_propagation();
const button = (id, label, { bg = '#303339', fg = C.text, onClick, disabled = false } = {}) =>
  div().id(id).px(14).py(8).rounded(7).bg(bg).text_color(fg).text_size(12).font_semibold().cursor_pointer().opacity(disabled ? 0.45 : 1)
    .on_mouse_down('left', stop).when(!disabled, (e) => e.on_click(onClick)).child(label);
const check = (on) => div().size(16).flex_none().rounded(4).border(1).border_color(on ? C.green : '#5a5e66').bg(on ? C.green : '#00000000')
  .flex().items_center().justify_center().text_size(11).font_semibold().text_color('#10291d').child(on ? '✓' : '');
const toggle = (on) => h_flex().w(34).h(20).flex_none().rounded(10).p(2).bg(on ? C.green : '#3a3d44').when(on, (e) => e.justify_end())
  .child(div().size(16).rounded(8).bg('#ffffff'));
const section = (title, note) => v_flex().gap(2).pt(6)
  .child(div().text_size(11).font_semibold().text_color(C.faint).child(title.toUpperCase()))
  .when(!!note, (e) => e.child(div().text_size(11).text_color(C.faint).child(note)));
const field = (state) => Input.new(state).h(30).px(8).rounded(6).border(1).border_color(C.line).bg(C.field).text_size(12).text_color(C.text);
const machinesOf = (r) => r.machines.map((m) => m ?? 'Mac').join(' · ');

// The template editor, over the Agent Call window. folder: the template to show first.
export const editTemplates = (folder = null) => openOverlay({ kind: 'dialog', mod: 'call', modal: true, width: 0.86, height: 0.86, props: { role: 'template-editor', folder } });

export const openMenu = () => openOverlay({ kind: 'popup', mod: 'call', width: 320, props: { role: 'templates' } });
const openStart = (folder) => openOverlay({ kind: 'dialog', mod: 'call', width: 560, height: 640, props: { role: 'start', template: folder } });
export const openSettings = () => openOverlay({ kind: 'dialog', mod: 'call', width: 620, height: 700, props: { role: 'settings' } });

// --- The Meetings menu -----------------------------------------------------------------------

export function initMenu(view, cx) { load(view, cx); }

export function renderMenu(view) {
  const p = props(), close = () => closeOverlay(p.overlay), d = view.data;
  const row = (id, title, sub, onClick, color = C.text) => v_flex().id(id).px(12).py(8).gap(2).rounded(6).cursor_pointer().hover((s) => s.bg('#303339'))
    .on_click(onClick).child(div().text_size(13).font_semibold().text_color(color).child(title)).when(!!sub, (e) => e.child(div().text_size(11).text_color(C.dim).child(sub)));
  return v_flex().p(6).gap(2).bg(C.bg).text_color(C.text)
    .child(div().px(12).pt(6).pb(4).text_size(11).font_semibold().text_color(C.faint).child('MEETING TEMPLATES'))
    .when(view.loading && !d, (e) => e.child(div().px(12).py(8).text_size(12).text_color(C.dim).child('Loading…')))
    .when(!!view.error, (e) => e.child(div().px(12).py(8).text_size(12).text_color(C.red).child(view.error)))
    .when(!!d, (e) => e
      .children(d.templates.map((t) => row(`tpl-${t.folder}`, t.name, `${t.voice ? 'Voice' : 'Chat'} · ${t.about ?? t.agenda.join(' · ')}`, () => { close(); openStart(t.folder); })))
      .children(d.template_errors.map((x) => div().px(12).py(6).text_size(11).text_color(C.red).child(`${x.folder || 'Templates'}: can't be used. ${x.error}`)))
      .child(div().h(1).mx(8).my(4).bg(C.line))
      .child(row('tpl-edit', 'Edit templates…', 'Agendas, caps and the files each meeting writes', () => { close(); editTemplates(); }, C.dim)));
}

// --- Starting a meeting ----------------------------------------------------------------------

export function initStart(view, cx) {
  view.voice = false; view.repos = new Set(); view.llms = new Set();
  load(view, cx, (d) => {
    const t = d.templates.find((x) => x.folder === props().template);
    if (!t) return;
    view.voice = t.voice;
    const names = d.repos.map((r) => r.name), installed = d.llms.filter((l) => l.installed).map((l) => l.id);
    view.repos = new Set(t.repos === 'all' ? names : (t.repos ?? []).filter((n) => names.includes(n)));
    view.llms = new Set((t.llms ?? []).filter((id) => installed.includes(id)));
  });
}

export function renderStart(view) {
  const p = props(), close = () => closeOverlay(p.overlay), d = view.data;
  const t = d?.templates.find((x) => x.folder === p.template);
  const shell = (body, footer) => v_flex().size_full().bg(C.bg).text_color(C.text)
    .child(v_flex().id('start-body').flex_1().min_h(0).overflow_y_scrollbar().p(20).gap(12).child(body))
    .child(h_flex().flex_none().px(20).py(14).gap(8).justify_end().border_t(1).border_color(C.line).child(footer));
  if (!t) return shell(div().text_size(12).text_color(view.error ? C.red : C.dim).child(view.error ?? (view.loading ? 'Loading…' : `The ${p.template} template isn't there any more.`)), button('start-close', 'Close', { onClick: close }));

  const flip = (set, key) => (_e, cx) => { set.has(key) ? set.delete(key) : set.add(key); cx.notify(); };
  const installed = d.llms.filter((l) => l.installed), missing = d.llms.filter((l) => !l.installed);
  const now = active();
  const body = v_flex().gap(12)
    .child(v_flex().gap(4).child(div().text_size(17).font_semibold().child(t.name)).child(div().text_size(12).text_color(C.dim).child(t.about ?? '')))
    .child(div().text_size(11).text_color(C.faint).child(`Agenda: ${t.agenda.join(' · ')}`))
    .child(h_flex().id('start-voice').gap(10).items_center().px(12).py(10).rounded(8).bg(C.raised).cursor_pointer()
      .on_click((_e, cx) => { view.voice = !view.voice; cx.notify(); })
      .child(toggle(view.voice)).child(v_flex().gap(2).child(div().text_size(13).font_semibold().child(view.voice ? 'Voice on' : 'Voice off'))
        .child(div().text_size(11).text_color(C.dim).child(view.voice ? 'Grok talks with you on a call. Uses your mic.' : 'You type; Grok answers in the chat.'))))
    .child(section('Repos in this meeting', d.repos.length ? 'Grok can read their files and see the agents working in them.' : 'No repos in repos.json yet.'))
    .children(d.repos.map((r) => h_flex().id(`repo-${r.name}`).gap(10).items_center().px(12).py(8).rounded(7).cursor_pointer().hover((s) => s.bg(C.raised))
      .on_click(flip(view.repos, r.name)).child(check(view.repos.has(r.name)))
      .child(div().flex_1().min_w(0).truncate().text_size(13).child(r.name))
      .child(div().text_size(11).text_color(C.faint).child(`${r.github ?? 'no GitHub'} · ${machinesOf(r)}`))))
    .when(!!d.repos_error, (e) => e.child(div().text_size(11).text_color(C.red).child(d.repos_error)))
    .when(t.pick_llms === true, (e) => e
      .child(section('LLMs in the brainstorm', installed.length ? 'They type in the chat when Grok gives them a turn, read-only, on your own logins. Models and effort are in Settings.' : 'None of the LLM tools in Settings are installed on this Mac.'))
      .children(installed.map((l) => h_flex().id(`llm-${l.id}`).gap(10).items_center().px(12).py(8).rounded(7).cursor_pointer().hover((s) => s.bg(C.raised))
        .on_click(flip(view.llms, l.id)).child(check(view.llms.has(l.id)))
        .child(div().flex_1().text_size(13).child(l.name))
        .child(div().text_size(11).text_color(C.faint).child([l.model, l.effort].filter(Boolean).join(' · ')))))
      .when(missing.length > 0, (e) => e.child(div().px(12).text_size(11).text_color(C.faint).child(`Not installed here: ${missing.map((l) => l.name).join(', ')}`))))
    .when(!!now, (e) => e.child(div().text_size(11).text_color(C.yellow).child('Starting this ends the call or meeting you\'re in; it\'s saved first.')));
  // This window stays open until the meeting has its tab: what runs after closing it would be lost.
  const start = (_e, cx) => {
    if (view.starting) return;
    view.starting = true;
    cx.notify();
    cx.spawn(async (cx) => {
      try { await startMeeting({ folder: t.folder, name: t.name, voice: view.voice, repos: [...view.repos], llms: [...view.llms] }, cx); }
      finally { close(); }
    });
  };
  return shell(body, h_flex().gap(8)
    .child(button('start-cancel', 'Cancel', { onClick: close, disabled: !!view.starting }))
    .child(button('start-go', view.starting ? 'Starting…' : view.voice ? 'Start call' : 'Start chat', { bg: C.green, fg: '#10291d', onClick: start, disabled: !!view.starting })));
}

// --- Settings --------------------------------------------------------------------------------

const NUMBERS = [
  { key: 'meetings.max_minutes', label: 'Meeting length', unit: 'minutes' },
  { key: 'warn_before', label: 'Warning', unit: 'minutes before the end' },
  { key: 'meetings.cost_cap', label: 'Max spend per meeting', unit: 'dollars (what Grok bills)' },
  { key: 'meetings.max_replies', label: 'Max replies per meeting', unit: 'replies' },
  { key: 'meetings.replies_per_message', label: 'Agent replies per message of yours', unit: 'replies' },
];
const SWITCHES = [
  { key: 'meetings.record', label: 'Record', note: 'Save each meeting\'s transcript. Off: only its cost is saved.' },
  { key: 'meetings.write_up', label: 'Write summary and action items', note: 'Grok fills in the template\'s files when a meeting ends.' },
  { key: 'grok.duplex', label: 'Full duplex', note: 'Talk over Grok. Use headphones, or it hears itself.' },
];
const TEXTS = [
  { key: 'grok.voice', label: 'Grok\'s voice' },
  { key: 'grok.chat_model', label: 'Grok\'s chat model' },
];

export function initSettings(view, cx) {
  view.inputs = {}; view.values = {}; view.orig = {}; view.problems = [];
  load(view, cx, (d) => {
    const s = d.settings, m = s.meetings ?? {};
    const orig = {
      'meetings.max_minutes': m.max_minutes, warn_before: m.max_minutes - m.warn_minutes,
      'meetings.cost_cap': m.cost_cap, 'meetings.max_replies': m.max_replies, 'meetings.replies_per_message': m.replies_per_message,
      'meetings.record': m.record !== false, 'meetings.write_up': m.write_up !== false, 'grok.duplex': !!s.grok?.duplex,
      'grok.voice': s.grok?.voice ?? '', 'grok.chat_model': s.grok?.chat_model ?? '',
    };
    for (const l of d.llms) { orig[`llms.${l.id}.model`] = l.model ?? ''; orig[`llms.${l.id}.effort`] = l.effort ?? null; }
    view.orig = orig; view.values = { ...orig };
    const textKeys = [...NUMBERS.map((f) => f.key), ...TEXTS.map((f) => f.key), ...d.llms.map((l) => `llms.${l.id}.model`)];
    for (const key of textKeys) {
      const state = InputState.new({ value: String(orig[key] ?? '') });
      state.on('change', (_e, cx) => { view.values[key] = state.value(); cx.notify(); });
      view.inputs[key] = state;
    }
  });
}

// The changes to send to setup.js, or problems to show.
function changesOf(view) {
  const v = view.values, o = view.orig, changes = {}, problems = [];
  const num = (key, label) => { const n = Number(String(v[key]).trim()); if (String(v[key]).trim() === '' || !Number.isFinite(n)) problems.push(`${label}: not a number`); return n; };
  for (const f of NUMBERS) { const n = num(f.key, f.label); if (f.key !== 'warn_before' && n !== o[f.key]) changes[f.key] = n; }
  const max = Number(v['meetings.max_minutes']), lead = Number(v.warn_before);
  if (max !== o['meetings.max_minutes'] || lead !== o.warn_before) { changes['meetings.max_minutes'] = max; changes['meetings.warn_minutes'] = max - lead; }
  for (const f of SWITCHES) if (v[f.key] !== o[f.key]) changes[f.key] = v[f.key];
  for (const key of Object.keys(o)) {
    if (!/^grok\.(voice|chat_model)$|^llms\./.test(key)) continue;
    const x = typeof v[key] === 'string' ? v[key].trim() : v[key];
    if (x !== o[key]) changes[key] = x;
  }
  return { changes, problems };
}

export function renderSettings(view) {
  const p = props(), close = () => closeOverlay(p.overlay), d = view.data;
  const shell = (body, footer) => v_flex().size_full().bg(C.bg).text_color(C.text)
    .child(h_flex().flex_none().px(20).py(14).gap(10).items_center().border_b(1).border_color(C.line).child(icon('settings', 18)).child(div().text_size(16).font_semibold().child('Agent Call settings')))
    .child(v_flex().id('settings-body').flex_1().min_h(0).overflow_y_scrollbar().px(20).py(14).gap(10).child(body))
    .child(h_flex().flex_none().px(20).py(14).gap(8).items_center().border_t(1).border_color(C.line).child(footer));
  if (!d) return shell(div().text_size(12).text_color(view.error ? C.red : C.dim).child(view.error ?? 'Loading…'), h_flex().flex_1().justify_end().child(button('settings-close', 'Close', { onClick: close })));

  const v = view.values;
  const numberRow = (f) => h_flex().gap(10).items_center()
    .child(div().w(230).flex_none().text_size(13).child(f.label))
    .child(div().w(80).flex_none().child(field(view.inputs[f.key])))
    .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(C.faint).child(f.unit));
  const switchRow = (f) => h_flex().id(`set-${f.key}`).gap(10).items_center().py(4).cursor_pointer()
    .on_click((_e, cx) => { v[f.key] = !v[f.key]; cx.notify(); })
    .child(toggle(v[f.key])).child(v_flex().gap(1).child(div().text_size(13).child(f.label)).child(div().text_size(11).text_color(C.faint).child(f.note)));
  const textRow = (label, key, wide = 260) => h_flex().gap(10).items_center()
    .child(div().w(230).flex_none().text_size(13).child(label))
    .child(div().w(wide).flex_none().child(field(view.inputs[key])));
  const effortRow = (l) => {
    const key = `llms.${l.id}.effort`;
    return h_flex().gap(6).items_center().flex_wrap()
      .child(div().w(230).flex_none().text_size(11).text_color(C.faint).child('Effort'))
      .children((l.efforts ?? []).map((x) => div().id(`eff-${l.id}-${x}`).px(9).py(4).rounded(6).text_size(11).cursor_pointer()
        .bg(v[key] === x ? C.green : '#303339').text_color(v[key] === x ? '#10291d' : C.text)
        .on_click((_e, cx) => { v[key] = x; cx.notify(); }).child(x)));
  };

  const body = v_flex().gap(10)
    .when(!!d.settings_error, (e) => e.child(div().text_size(11).text_color(C.red).child(`${d.settings_error} The defaults are used until it's fixed; Save won't overwrite it.`)))
    .child(section('Meetings', 'Caps apply to every meeting; a template can set its own.'))
    .children(NUMBERS.map(numberRow))
    .children(SWITCHES.filter((f) => f.key.startsWith('meetings.')).map(switchRow))
    .child(section('Grok', 'The host. Its prices are in the mod\'s voice/config.json.'))
    .children(TEXTS.map((f) => textRow(f.label, f.key)))
    .children(SWITCHES.filter((f) => f.key.startsWith('grok.')).map(switchRow))
    .child(section('LLMs', 'Participants in Brainstorm, run on your own logins. Only installed ones can be picked.'))
    .children(d.llms.map((l) => v_flex().gap(6).px(12).py(10).rounded(8).bg(C.raised)
      .child(h_flex().gap(8).items_center().child(div().text_size(13).font_semibold().child(l.name))
        .child(div().text_size(11).text_color(l.installed ? C.green : C.faint).child(l.installed ? 'installed' : 'not installed')))
      .child(textRow('Model', `llms.${l.id}.model`, 240))
      .when((l.efforts ?? []).length > 0, (e) => e.child(effortRow(l)))))
    .child(section('Templates', 'Agendas, caps and the formats each meeting writes.'))
    .children(d.templates.map((t) => div().text_size(12).child(`${t.name} · ${t.voice ? 'voice' : 'chat'} · ${t.agenda.length} agenda items${t.pick_llms ? ' · picks LLMs' : ''}`)))
    .children(d.template_errors.map((x) => div().text_size(11).text_color(C.red).child(`${x.folder || 'Templates'}: can't be used. ${x.error}`)))
    .child(h_flex().gap(8).pt(2)
      .child(button('settings-templates', 'Edit templates…', { onClick: () => { close(); editTemplates(); } }))
      .child(button('settings-folder', 'Open Meetings folder', { onClick: () => exec('open', [d.files.home]).catch(() => {}) })))
    .child(div().pt(4).text_size(11).text_color(C.faint).child(`Saved in ${d.files.settings}. Meetings and costs.csv are in ${d.files.home}.`))
    .when(view.problems.length > 0, (e) => e.children(view.problems.map((x) => div().text_size(12).text_color(C.red).child(x))));

  const save = (_e, cx) => {
    const { changes, problems } = changesOf(view);
    view.problems = problems;
    if (problems.length) return cx.notify();
    if (!Object.keys(changes).length) return close();
    cx.spawn(async (cx) => {
      const r = await setup('save', JSON.stringify(changes));
      let out;
      try { out = JSON.parse(r.stdout); } catch { out = { ok: false, errors: [(r.stderr || 'Saving failed').trim()] }; }
      if (out.ok) return close();
      view.problems = out.errors;
      cx.notify();
    });
  };
  return shell(body, h_flex().flex_1().gap(8).items_center()
    .child(div().flex_1().text_size(11).text_color(C.faint).child('A meeting already going keeps its settings.'))
    .child(button('settings-cancel', 'Cancel', { onClick: close }))
    .child(button('settings-save', 'Save', { bg: C.green, fg: '#10291d', onClick: save })));
}

// --- The template editor ---------------------------------------------------------------------
// Templates on the left (broken ones too, so they can be fixed), the chosen file on the right.
// Saving goes through setup.js, which checks template.json first and won't overwrite a file that
// changed on disk since it was opened.

const fileKey = (folder, name) => `${folder}/${name}`;
const changed = (view) => Object.entries(view.states).filter(([k, st]) => st.value() !== view.original[k]).map(([k]) => k);

export function initEditor(view, cx) {
  view.folder = props()?.folder ?? null; view.file = null; view.files = {}; view.states = {}; view.original = {};
  view.problems = []; view.note = null; view.closing = false;
  view.copyName = InputState.new({ value: '' });
  view.copyName.on('change', (_e, cx) => cx.notify());
  reloadEditor(view, cx);
}

function reloadEditor(view, cx, select = null) {
  load(view, cx, (d) => {
    const folders = [...d.templates.map((t) => t.folder), ...d.template_errors.map((x) => x.folder).filter(Boolean)];
    view.folders = [...new Set(folders)].sort((a, b) => (a === '1-1' ? -1 : b === '1-1' ? 1 : a.localeCompare(b)));
    const want = select ?? view.folder;
    openFolder(view, cx, view.folders.includes(want) ? want : view.folders[0] ?? null);
  });
}

function openFolder(view, cx, folder) {
  view.folder = folder; view.problems = []; view.note = null;
  if (!folder) return;
  cx.spawn(async (cx) => {
    const r = await setup('files', folder);
    let out;
    try { out = JSON.parse(r.stdout); } catch { out = { ok: false, errors: [(r.stderr || 'Couldn\'t read the template').trim()] }; }
    if (!out.ok) { view.problems = out.errors; return cx.notify(); }
    view.files[folder] = out.files;
    for (const f of out.files) {
      const key = fileKey(folder, f.name);
      if (!view.states[key]) {
        view.original[key] = f.text;
        const st = EditorState.new({ language: f.name.endsWith('.json') ? 'json' : 'markdown', value: f.text, soft_wrap: true, font_family: appSettings()?.font_family });
        st.on('change', (_e, cx) => cx.notify());
        view.states[key] = st;
      }
    }
    if (!view.file || !out.files.some((f) => fileKey(folder, f.name) === view.file)) view.file = out.files[0] ? fileKey(folder, out.files[0].name) : null;
    cx.notify();
  });
}

function saveFile(view, cx) {
  const key = view.file, st = view.states[key];
  if (!st) return;
  const [folder, name] = [key.slice(0, key.indexOf('/')), key.slice(key.indexOf('/') + 1)];
  const text = st.value();
  cx.spawn(async (cx) => {
    const r = await setup('write', folder, name, text, view.original[key]);
    let out;
    try { out = JSON.parse(r.stdout); } catch { out = { ok: false, errors: [(r.stderr || 'Saving failed').trim()] }; }
    view.problems = out.ok ? [] : out.errors;
    if (out.ok) { view.original[key] = text; view.note = `Saved ${name}.`; if (name === 'template.json') load(view, cx); }
    cx.notify();
  });
}

function revertFile(view, cx) {
  const key = view.file;
  if (!key) return;
  delete view.states[key]; delete view.original[key];
  view.problems = []; view.note = null;
  openFolder(view, cx, key.slice(0, key.indexOf('/')));
}

function copyFolder(view, cx) {
  const name = view.copyName.value().trim();
  if (!name || !view.folder) return;
  cx.spawn(async (cx) => {
    const r = await setup('copy', view.folder, name);
    let out;
    try { out = JSON.parse(r.stdout); } catch { out = { ok: false, errors: [(r.stderr || 'Copying failed').trim()] }; }
    if (!out.ok) { view.problems = out.errors; return cx.notify(); }
    view.copyName.set_value?.('');
    view.file = null;
    reloadEditor(view, cx, out.folder);
  });
}

export function renderEditor(view) {
  const p = props(), d = view.data, dirty = changed(view);
  const close = (_e, cx) => {
    if (dirty.length && !view.closing) { view.closing = true; view.problems = [`Unsaved changes in ${dirty.map((k) => k.replace('/', ' / ')).join(', ')}. Close again to drop them.`]; return cx.notify(); }
    closeOverlay(p.overlay);
  };
  const broken = (folder) => d?.template_errors.find((x) => x.folder === folder);
  const nameOf = (folder) => d?.templates.find((t) => t.folder === folder)?.name ?? folder;

  const side = v_flex().id('editor-side').w(230).flex_none().h_full().overflow_y_scrollbar().p(10).gap(2).border_r(1).border_color(C.line).bg(C.raised)
    .child(div().px(8).pt(4).pb(6).text_size(11).font_semibold().text_color(C.faint).child('TEMPLATES'))
    .when(!d, (e) => e.child(div().px(8).text_size(12).text_color(view.error ? C.red : C.dim).child(view.error ?? 'Loading…')))
    .children((view.folders ?? []).map((folder) => v_flex().gap(1)
      .child(h_flex().id(`ed-${folder}`).px(8).py(6).gap(6).items_center().rounded(6).cursor_pointer().bg(folder === view.folder ? '#303339' : '#00000000').hover((s) => s.bg('#303339'))
        .on_click((_e, cx) => { view.file = null; openFolder(view, cx, folder); })
        .child(div().flex_1().min_w(0).truncate().text_size(13).font_semibold().text_color(broken(folder) ? C.red : C.text).child(nameOf(folder)))
        .when(!!broken(folder), (e) => e.child(div().text_size(10).text_color(C.red).child('broken'))))
      .when(folder === view.folder, (e) => e.children((view.files[folder] ?? []).map((f) => {
        const key = fileKey(folder, f.name), on = key === view.file, unsaved = dirty.includes(key);
        return h_flex().id(`ed-${key}`).pl(20).pr(8).py(4).gap(6).items_center().rounded(5).cursor_pointer().bg(on ? C.field : '#00000000').hover((s) => s.bg(C.field))
          .on_click((_e, cx) => { view.file = key; view.problems = []; view.note = null; cx.notify(); })
          .child(div().flex_1().min_w(0).truncate().text_size(12).text_color(on ? C.text : C.dim).child(f.name))
          .when(unsaved, (e) => e.child(div().size(6).rounded(3).bg(C.yellow)));
      })))))
    .child(div().h(1).my(8).bg(C.line))
    .child(div().px(8).text_size(11).text_color(C.faint).child(`New template from ${view.folder ? nameOf(view.folder) : '…'}`))
    .child(div().px(8).pt(4).child(field(view.copyName)))
    .child(div().px(8).pt(6).child(button('ed-copy', 'Duplicate', { onClick: (_e, cx) => copyFolder(view, cx), disabled: !view.folder || !view.copyName.value().trim() })));

  const st = view.file && view.states[view.file];
  const fileName = view.file ? view.file.slice(view.file.indexOf('/') + 1) : '';
  const problem = view.folder && broken(view.folder);
  const main = v_flex().flex_1().min_w(0).h_full()
    .child(h_flex().flex_none().px(16).py(10).gap(10).items_center().border_b(1).border_color(C.line)
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().text_size(14).font_semibold().truncate().child(view.folder ? `${nameOf(view.folder)} / ${fileName}` : 'No template'))
        .child(div().text_size(11).text_color(C.faint).truncate().child(fileName === 'template.json' ? 'Agenda, voice, repos, LLMs, caps, and the files it writes. Checked before it saves.' : fileName ? 'The format Grok fills in when a meeting of this type ends.' : '')))
      .child(button('ed-revert', 'Revert', { onClick: (_e, cx) => revertFile(view, cx), disabled: !st || !dirty.includes(view.file) }))
      .child(button('ed-save', 'Save', { bg: C.green, fg: '#10291d', onClick: (_e, cx) => saveFile(view, cx), disabled: !st || !dirty.includes(view.file) })))
    .when(!!problem, (e) => e.child(div().flex_none().px(16).py(8).bg('#3a2226').text_size(12).text_color(C.red).child(`This template can't be used until it's fixed: ${problem.error}`)))
    .child(v_flex().flex_1().min_h(0).px(10).py(8).bg(C.field)
      .child(st ? Editor.new(st).flex_1().min_h(0).text_size(13) : div().p(10).text_size(12).text_color(C.dim).child(view.folder ? 'Loading…' : 'Pick a template.')))
    .child(h_flex().flex_none().px(16).py(10).gap(10).items_center().border_t(1).border_color(C.line)
      .child(v_flex().flex_1().min_w(0).gap(2)
        .children(view.problems.map((x) => div().text_size(12).text_color(C.red).child(x)))
        .when(!view.problems.length, (e) => e.child(div().text_size(11).text_color(view.note ? C.green : C.faint).child(view.note ?? (d ? `In ${d.files.templates}` : '')))))
      .child(button('ed-close', view.closing && dirty.length ? 'Close anyway' : 'Close', { onClick: close })));

  return h_flex().id('template-editor').size_full().bg(C.bg).text_color(C.text)
    .on_key_down((e, cx) => { if (e.key === 's' && e.modifiers.platform && st && dirty.includes(view.file)) { saveFile(view, cx); cx.stop_propagation(); } })
    .child(side).child(main);
}

// --- Past meetings: the Transcripts menu and the viewer ---------------------------------------

async function setupJson(...args) {
  const r = await setup(...args);
  let out;
  try { out = JSON.parse(r.stdout); } catch { throw new Error((r.stderr || r.stdout || 'setup.js failed').trim().split('\n').pop()); }
  if (!out.ok) throw new Error(out.errors?.join(' ') || 'setup.js failed');
  return out;
}
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const dayOf = (date) => { const [y, m, d] = date.split('-').map(Number); return `${MONTHS[m - 1]} ${d}${y === new Date().getFullYear() ? '' : `, ${y}`}`; };
const FILE_NAMES = { 'transcript.md': 'Transcript', 'summary.md': 'Summary', 'action-items.md': 'Action items', 'cost.md': 'Cost' };
const fileLabel = (name) => FILE_NAMES[name] ?? name.replace(/\.md$/, '');

export const openPast = () => openOverlay({ kind: 'popup', mod: 'call', width: 360, props: { role: 'past' } });
const openViewer = (folder, file = null) => openOverlay({ kind: 'dialog', mod: 'call', width: 0.8, height: 0.86, props: { role: 'viewer', folder, file } });

export function initPast(view, cx) {
  view.loading = true;
  cx.spawn(async (cx) => {
    try { view.past = await setupJson('meetings'); view.error = null; } catch (e) { view.error = String(e?.message ?? e); }
    view.loading = false;
    cx.notify();
  });
}

export function renderPast(view) {
  const p = props(), close = () => closeOverlay(p.overlay), list = view.past?.meetings ?? [];
  return v_flex().id('past-list').max_h(520).overflow_y_scrollbar().p(6).gap(2).bg(C.bg).text_color(C.text)
    .child(div().px(12).pt(6).pb(4).text_size(11).font_semibold().text_color(C.faint).child('PAST MEETINGS'))
    .when(view.loading, (e) => e.child(div().px(12).py(8).text_size(12).text_color(C.dim).child('Loading…')))
    .when(!!view.error, (e) => e.child(div().px(12).py(8).text_size(12).text_color(C.red).child(view.error)))
    .when(!view.loading && !view.error && !list.length, (e) => e.child(div().px(12).py(8).text_size(12).text_color(C.dim).child('No meetings yet. Their transcripts show up here.')))
    .children(list.map((m) => v_flex().id(`past-${m.folder}`).px(12).py(8).gap(2).rounded(6).cursor_pointer().hover((s) => s.bg('#303339'))
      .on_click(() => { close(); openViewer(m.folder); })
      .child(h_flex().gap(8).items_center()
        .child(div().flex_1().min_w(0).truncate().text_size(13).font_semibold().child(m.template))
        .child(div().text_size(11).text_color(C.dim).child(`${dayOf(m.date)} · ${m.time}`)))
      .child(div().text_size(11).text_color(C.faint).truncate().child(m.files.length ? m.files.map(fileLabel).join(' · ') : 'Cost only (recording was off)'))));
}

export function initViewer(view, cx) {
  const p = props();
  view.loading = true;
  cx.spawn(async (cx) => {
    try {
      view.meeting = await setupJson('meeting', p.folder);
      view.file = view.meeting.files.find((f) => f.name === p.file)?.name ?? view.meeting.files[0]?.name ?? null;
      view.error = null;
    } catch (e) { view.error = String(e?.message ?? e); }
    view.loading = false;
    cx.notify();
  });
}

export function renderViewer(view) {
  const p = props(), close = () => closeOverlay(p.overlay), m = view.meeting;
  const shown = m?.files.find((f) => f.name === view.file);
  const [date, time, ...rest] = (p.folder ?? '').split(' ');
  return v_flex().id('viewer').size_full().bg(C.bg).text_color(C.text)
    .on_key_down((e, cx) => { if (e.key === 'escape') { close(); cx.stop_propagation(); } })
    .child(h_flex().flex_none().px(18).py(12).gap(12).items_center().border_b(1).border_color(C.line)
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().text_size(15).font_semibold().truncate().child(rest.join(' ') || 'Meeting'))
        .child(div().text_size(11).text_color(C.faint).child(date ? `${dayOf(date)} · ${time?.replace('-', ':')}` : '')))
      .child(h_flex().gap(4).children((m?.files ?? []).map((f) => div().id(`viewer-${f.name}`).px(10).py(6).rounded(6).text_size(12).cursor_pointer()
        .bg(f.name === view.file ? '#303339' : '#00000000').text_color(f.name === view.file ? C.text : C.dim).hover((s) => s.bg('#303339'))
        .on_click((_e, cx) => { view.file = f.name; cx.notify(); }).child(fileLabel(f.name)))))
      .child(button('viewer-folder', 'Open folder', { onClick: () => m && exec('open', [m.path]) }))
      .child(button('viewer-close', 'Close', { onClick: close })))
    .child(v_flex().id('viewer-body').flex_1().min_h(0).overflow_y_scrollbar().px(28).py(18).font_family('Helvetica Neue')
      .when(view.loading, (e) => e.child(div().text_size(12).text_color(C.dim).child('Loading…')))
      .when(!!view.error, (e) => e.child(div().text_size(12).text_color(C.red).child(view.error)))
      .when(!view.loading && !view.error && !shown, (e) => e.child(div().text_size(12).text_color(C.dim).child('This meeting saved only its cost (recording was off).')))
      .when(!!shown, (e) => e.child(TextView.markdown(`viewer-text-${view.file}`, shown.text).selectable(true))));
}

// --- Reactions --------------------------------------------------------------------------------
// The same list as voice/reactions.js, which checks them.
const REACTIONS = [
  { emoji: '👍', name: 'Like' }, { emoji: '🤯', name: 'Mind blown' }, { emoji: '❤️', name: 'Love it' }, { emoji: '😂', name: 'Funny' },
  { emoji: '👏', name: 'Nice work' }, { emoji: '🎉', name: 'Yes!' }, { emoji: '🤔', name: 'Not sure' }, { emoji: '👎', name: 'Disagree' },
];
export const openReactions = (terminal) => openOverlay({ kind: 'popup', mod: 'call', width: 300, props: { role: 'react', terminal } });

export function renderReactions(view) {
  const p = props(), close = () => closeOverlay(p.overlay);
  const send = (emoji) => (_e, cx) => {
    close();
    cx.spawn(async () => { await setup('react', p.terminal, emoji); });
  };
  return v_flex().p(10).gap(8).bg(C.bg).text_color(C.text)
    .child(div().px(4).text_size(11).font_semibold().text_color(C.faint).child('REACT TO WHAT WAS JUST SAID'))
    .child(h_flex().flex_wrap().gap(6).children(REACTIONS.map((r) => v_flex().id(`react-${r.name}`).w(62).py(8).gap(4).items_center().rounded(8).cursor_pointer()
      .hover((s) => s.bg('#303339')).on_click(send(r.emoji))
      .child(div().text_size(24).child(r.emoji)).child(div().text_size(10).text_color(C.dim).child(r.name)))));
}
