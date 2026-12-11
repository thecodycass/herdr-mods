import { View, div, svg, image } from 'gpui-kit';
import { h_flex, v_flex } from 'gpui-base';
import { agents, panes, props, run, setAgentOrder, terminals, exec, shared, setShared, openOverlay, closeOverlay } from 'herdr';
import { CALL, active, mutedNow, savingNow, startCall, endCall, toggleMute, adopt, floor, finish, showChat, notesOpen, toggleNotes } from './calls.js';
import { surfaces } from './palette.js';
import { C, icon, openMenu, openSettings, openPast, openReactions, renderReactions, initMenu, renderMenu, initStart, renderStart, initSettings, renderSettings, initEditor, renderEditor, initPast, renderPast, initViewer, renderViewer } from './meetings-ui.js';

// Clicking a participant asks first: a call costs money, so none starts by accident.
function askToCall(a) {
  const now = active();
  if (now?.target === a.address) { startCall(a); return; }   // the call you're on: just bring its window back
  openOverlay({ kind: 'dialog', mod: 'call', width: 400, props: { role: 'confirm', target: a.address } });
}

const status = a => ({ working:'Speaking · working', blocked:'Needs you', done:'Finished', idle:'Camera off' })[a.status];
const pill = (text, color=C.dim) => div().px(9).py(4).rounded(6).bg('#191b1fcc').text_size(11).text_color(color).child(text);
const stopPress = (_e, cx) => cx.stop_propagation();   // the top bar drags the window; its buttons shouldn't

export default class Call extends View {
  init(p, cx) {
    this.role = (props() ?? p ?? {}).role ?? 'toolbar';
    this.S = surfaces(!!(props() ?? p ?? {}).glass);
    // The top bar is always there, so it also picks up a call the mod lost track of.
    // When a meeting has ended it also takes you back to where you were.
    if (this.role === 'top') { adopt(); cx.timer.every(1000, cx => { finish(); adopt(); cx.notify(); }); }
    if (this.role === 'templates') initMenu(this, cx);
    if (this.role === 'start') initStart(this, cx);
    if (this.role === 'settings') initSettings(this, cx);
    if (this.role === 'template-editor') initEditor(this, cx);
    if (this.role === 'past') initPast(this, cx);
    // A reaction shows on a tile for a few seconds, so the gallery redraws while one does.
    if (this.role === 'gallery') cx.timer.every(1000, cx => { const c = active(); if (c && Date.now() - (floor(c).reaction?.at ?? 0) < 9000) cx.notify(); });
    if (this.role === 'viewer') initViewer(this, cx);
  }
  render() {
    if (this.role === 'templates') return renderMenu(this);
    if (this.role === 'start') return renderStart(this);
    if (this.role === 'settings') return renderSettings(this);
    if (this.role === 'template-editor') return renderEditor(this);
    if (this.role === 'past') return renderPast(this);
    if (this.role === 'react') return renderReactions(this);
    if (this.role === 'viewer') return renderViewer(this);
    if (this.role === 'top') return this.top();
    if (this.role === 'gallery') return this.gallery();
    if (this.role === 'pane') return this.pane();
    if (this.role === 'callbar') return this.callbar();
    if (this.role === 'confirm') return this.confirm();
    return this.toolbar();
  }
  // The top bar: the Meetings menu on the left, what's on now, and Settings on the right.
  top() {
    const call = active();
    const secs = call?.startedAt ? Math.floor((Date.now() - call.startedAt) / 1000) : 0;
    const clock = `${String(Math.floor(secs / 60)).padStart(2, '0')}:${String(secs % 60).padStart(2, '0')}`;
    return h_flex().size_full().px(20).gap(16).items_center().bg(this.S.top).text_color(C.text)
      .child(h_flex().id('top-meetings').gap(8).items_center().px(12).py(8).rounded(8).bg(this.S.button).cursor_pointer().hover(s => s.bg(this.S.buttonHover))
        .on_mouse_down('left', stopPress).on_click(() => openMenu())
        .child(icon('people', 16)).child(div().text_size(13).font_semibold().child('Meetings')).child(icon('chevron-down', 14).text_color(C.dim)))
      .child(h_flex().id('top-past').gap(8).items_center().px(12).py(8).rounded(8).cursor_pointer().text_color(C.dim).hover(s => s.bg(this.S.button).text_color(C.text))
        .on_mouse_down('left', stopPress).on_click(() => openPast())
        .child(icon('chat', 15)).child(div().text_size(12).child('Transcripts')).child(icon('chevron-down', 13)))
      .child(v_flex().flex_1().min_w(0).gap(2)
        .child(div().text_size(15).font_semibold().truncate().child(call ? call.title ?? 'Meeting' : 'Agent Call'))
        .child(div().text_size(11).text_color(C.dim).truncate().child(call ? `${call.mode === 'voice' ? 'Voice' : 'Chat'} · ${call.template ?? '1:1'}${call.leaving ? ' · saving' : ''}` : 'Click an agent to call it, or start a meeting from Meetings')))
      .when(!!call?.startedAt, e => e.child(h_flex().gap(7).items_center().text_size(12).text_color(C.dim).child(icon('clock', 15)).child(div().child(clock))))
      .child(h_flex().id('top-notes').gap(7).items_center().px(12).py(8).rounded(8).cursor_pointer().bg(notesOpen() ? this.S.button : '#00000000').text_color(notesOpen() ? C.text : C.dim).hover(s => s.bg(this.S.button).text_color(C.text))
        .on_mouse_down('left', stopPress).on_click((_e, cx) => { toggleNotes(); cx.notify(); })
        .child(icon('notes', 16)).child(div().text_size(12).child('Scratch Pad')))
      .child(h_flex().id('top-settings').gap(7).items_center().px(12).py(8).rounded(8).cursor_pointer().text_color(C.dim).hover(s => s.bg(this.S.button).text_color(C.text))
        .on_mouse_down('left', stopPress).on_click(() => openSettings())
        .child(icon('settings', 16)).child(div().text_size(12).child('Settings')));
  }
  // The meeting's own participants: Grok, and the LLMs it gives turns to. Lit while they have the floor.
  meetingTiles(call) {
    const { people, speaking, reaction } = floor(call), voice = call.mode === 'voice', muted = mutedNow(call), saving = savingNow(call) || call.leaving;
    const NAMES = { grok: 'Grok', claude: 'Claude', codex: 'Codex', gemini: 'Gemini', deepseek: 'DeepSeek' };
    const programIcon = id => agents().find(a => (id === 'claude' && a.program.name === 'Claude Code') || (id === 'codex' && a.program.name === 'Codex'))?.program;
    return people.map((id, i) => {
      const on = speaking === id, host = id === 'grok', prog = !host && programIcon(id);
      const glyph = host ? icon('wave', 38).text_color(on ? '#10291d' : C.text)
        : prog?.icon ? (prog.tint ? svg(prog.icon).text_color(prog.color ?? '#ffffff') : image(prog.icon)).size(43) : icon('people', 40);
      const state = saving ? 'Writing up' : host ? (on ? (voice ? 'Speaking' : 'Typing…') : voice ? (muted ? 'You\'re muted' : 'Listening') : 'Host')
        : on ? 'Thinking…' : 'Waiting for a turn';
      const reacted = reaction && reaction.who === id && Date.now() - reaction.at < 8000;
      return v_flex().id(`meeting-${id}`).flex_1().min_w(0).h_full().relative().rounded(10).bg(this.S.tile).border(2).border_color(on ? C.green : this.S.line).overflow_hidden()
        .child(h_flex().w_full().h(32).flex_none().px(9).pt(5).justify_between().items_center()
          .child(h_flex().gap(5).items_center().px(7).py(2).rounded(5).bg('#49d39233').text_color(C.green).child(div().size(6).rounded(3).bg(C.green)).child(div().text_size(10).font_semibold().child(host ? 'Host' : 'In meeting')))
          .child(icon(host && voice && !muted ? 'mic' : 'mic-off', 16).text_color(on ? C.green : C.dim)))
        .child(v_flex().flex_1().items_center().justify_center().gap(10)
          .child(div().size(72).rounded(36).bg(on ? C.green : ['#375e57', '#514b72', '#43596f', '#6c5141'][i % 4]).border(on ? 3 : 0).border_color('#49d39266').flex().items_center().justify_center().child(glyph))
          .child(div().text_size(11).text_color(on ? C.green : C.dim).child(state)))
        .child(v_flex().p(10).gap(3).child(div().text_size(12).font_semibold().truncate().child(NAMES[id] ?? id))
          .child(div().text_size(10).text_color(C.dim).truncate().child(host ? `${voice ? 'Voice' : 'Chat'} · ${call.template ?? 'Meeting'}` : 'Reads the repos · read-only')))
        .when(!!reacted, e => e.child(div().absolute().top(38).right(14).size(44).rounded(22).bg('#303339').border(2).border_color(C.green).flex().items_center().justify_center().text_size(24).child(reaction.emoji)));
    });
  }
  gallery() {
    const all=agents();
    setAgentOrder(all.map(a=>a.address));
    const call=active();
    // Everyone is in the gallery, so any agent can be called. During a call it shows only who's in
    // it: Grok, the LLMs it was started with, and the agents working in its repos.
    const inCall=call ? new Set(floor(call).agents) : null;
    const list=call ? all.filter(a=>inCall.has(a.address)) : all;
    return h_flex().size_full().gap(10).text_color(C.text).children(call ? this.meetingTiles(call) : []).children(list.map((a,i)=> {
      const active=a.status==='working', needs=a.status==='blocked', onCall=call?.target===a.address;
      const colors=['#514b72','#43596f','#6c5141','#375e57','#5e4662','#535b3e','#4b536d'];
      const glyph=a.program.icon ? (a.program.tint ? svg(a.program.icon).text_color(a.program.color ?? '#ffffff') : image(a.program.icon)).size(43) : icon('people',40);
      return v_flex().id(`person-${a.address}`).flex_1().min_w(0).h_full().relative().rounded(10).bg(this.S.tile).border(2).border_color(onCall||active?C.green:this.S.line).overflow_hidden().cursor_pointer()
        .on_click(()=>askToCall(a))
        .child(h_flex().w_full().h(32).flex_none().px(9).pt(5).justify_between().items_center()
          .child(onCall ? h_flex().gap(5).items_center().px(7).py(2).rounded(5).bg('#49d39233').text_color(C.green).child(div().size(6).rounded(3).bg(C.green)).child(div().text_size(10).font_semibold().child('On call'))
            : needs ? h_flex().gap(4).items_center().text_color('#ffd68b').child(icon('hand',19)).child(div().text_size(10).child('Needs you')) : div())
          .child(icon('mic-off',16).text_color(C.dim)))
        .child(v_flex().flex_1().items_center().justify_center().gap(10)
          .child(div().size(72).rounded(36).bg(colors[i%colors.length]).flex().items_center().justify_center().child(glyph))
          .child(div().text_size(11).text_color(active?C.green:C.dim).child(status(a))))
        .child(v_flex().p(10).gap(3).child(div().text_size(12).font_semibold().truncate().child(a.program.name)).child(div().text_size(10).text_color(C.dim).truncate().child(`${a.space_name} / ${a.tab_name}`)));
    }));
  }
  pane() {
    const p=panes().find(p=>p.pane===props().pane);
    // A mod pane, such as the meeting's Scratch Pad note, has no program.
    if (p && !p.terminal) return h_flex().size_full().px(12).gap(8).items_center().bg(this.S.head).border_t(1).border_color(this.S.headLine).text_color(C.text)
      .child(icon('notes',15).text_color(C.dim)).child(div().text_size(13).font_semibold().child(p.mod==='scratchpad'?'Meeting notes':p.title ?? p.mod ?? 'Panel'));
    const call=active();
    if (p && call && p.terminal===call.terminal) {
      const { speaking } = floor(call);
      const who = speaking==='grok' ? (call.mode==='voice'?'Grok is speaking':'Grok is typing') : speaking ? `${({claude:'Claude',codex:'Codex'})[speaking] ?? speaking} is thinking` : call.mode==='voice' ? 'Listening' : 'Your turn';
      return h_flex().size_full().px(12).items_center().justify_between().bg(this.S.head).border_t(speaking?3:1).border_color(speaking?C.green:this.S.headLine).text_color(C.text)
        .child(h_flex().gap(8).items_center().child(icon(call.mode==='voice'?'wave':'chat',15).text_color(C.dim)).child(div().text_size(13).font_semibold().child(`${call.template ?? 'Meeting'} · ${call.mode==='voice'?'transcript':'chat'}`)))
        .child(pill(who, speaking?C.green:C.dim));
    }
    const working=p?.status==='working';
    return h_flex().size_full().px(12).items_center().justify_between().bg(this.S.head).border_t(working?3:1).border_color(working?C.green:this.S.headLine).text_color(C.text)
      .child(h_flex().gap(8).items_center().child(icon('mic-off',15).text_color(C.dim)).child(div().text_size(13).font_semibold().child(p?.program?.name ?? 'Participant')))
      .child(pill(working?'Speaking · working': p?.status==='blocked'?'Needs you':'Screen shared',working?C.green:C.dim));
  }
  toolbar() {
    const call=active(), muted=mutedNow(call), chat=call?.mode==='chat', leaving=!!call?.leaving;
    const button=(name,label,green=false)=>v_flex().w(90).gap(7).items_center().text_color(green?C.green:C.text).child(icon(name,24)).child(div().text_size(11).child(label));
    return h_flex().size_full().px(26).bg(this.S.bar).items_center().text_color(C.text)
      // The microphone only means something during a call.
      .child(h_flex().gap(2).items_center()
        .when(!!call, e=>e.child(div().id('toolbar-mic').cursor_pointer().on_click(()=>toggleMute()).opacity(chat?0.45:1)
          .child(button(!chat&&!muted?'mic':'mic-off', chat?'Chat only':muted?'Unmute':'Mute', !chat&&!muted)))))
      .child(div().flex_1())
      .child(h_flex().gap(6).items_center().child(button('people',`Participants (${call ? floor(call).people.length + agents().filter(a=>floor(call).agents.includes(a.address)).length : agents().length})`))
        .when(!!call, e=>e.child(div().id('toolbar-chat').cursor_pointer().on_click(()=>showChat()).child(button('chat', call?.mode==='voice'?'Transcript':'Chat'))))
        .when(!!call, e=>e.child(div().id('toolbar-react').cursor_pointer().on_click(()=>openReactions(call.terminal)).child(button('smile','Reactions')))))
      .child(div().flex_1())
      .child(div().id('toolbar-leave').px(25).py(12).rounded(8).bg('#d9454d').text_size(13).font_semibold().cursor_pointer().opacity(call?1:0.45)
        .on_click((_e, cx)=>cx.spawn(async ()=>endCall())).child(leaving?'Saving · end now':chat?'Leave chat':call?'Leave call':'Leave'));
  }
  // The pop-up before a call: Call / Cancel, or with a call already on, Move call here / Just view / Cancel.
  confirm() {
    const p=props(), a=agents().find(x=>x.address===p.target), now=active();
    const current=now&&agents().find(x=>x.address===now.target);
    const close=()=>closeOverlay(p.overlay);
    const btn=(id,label,bg,fg,act)=>div().id(id).px(14).py(8).rounded(7).bg(bg).text_color(fg).text_size(12).font_semibold().cursor_pointer().on_click(act).child(label);
    if (!a) return v_flex().p(18).gap(12).bg(C.bg).text_color(C.text).child(div().child('That agent is gone.')).child(h_flex().justify_end().child(btn('confirm-close','Close','#303339',C.text,close)));
    const where=`${a.space_name} / ${a.tab_name}`;
    return v_flex().p(18).gap(14).bg(C.bg).text_color(C.text)
      .child(h_flex().gap(12).items_center()
        .child(div().size(40).rounded(20).bg('#263b32').text_color(C.green).flex().items_center().justify_center().child(icon(current?'people':'mic',20)))
        .child(v_flex().gap(3).min_w(0)
          .child(div().text_size(15).font_semibold().child(current?`Move the call to ${a.program.name}?`:`Call ${a.program.name}?`))
          .child(div().text_size(11).text_color(C.dim).truncate().child(where))))
      .child(div().text_size(12).text_color(C.dim).child(current
        ? `You're on a call about ${current.program.name} (${current.space_name} / ${current.tab_name}). Moving ends it (it's saved first) and starts a new call briefed on this agent. Just view shows its screens and keeps your call.`
        : now ? `Starts a voice call briefed on this agent. The ${now.template ?? 'meeting'} you're in ends first; it's saved.` : 'Starts a voice call briefed on this agent. It keeps working while you talk.'))
      .child(h_flex().gap(8).justify_end()
        .child(btn('confirm-cancel','Cancel','#303339',C.text,close))
        .when(!!current, e=>e.child(btn('confirm-view','Just view','#303339',C.text,()=>{ close(); run('agent.focus',{terminal:a.address}); })))
        .child(btn('confirm-call', current?'Move call here':'Call', C.green, '#10291d', (_e,cx)=>{ close(); cx.spawn(async ()=>startCall(a)); })));
  }
  // The bar on the call window: who it's with, mute, leave. A press elsewhere on it drags the window.
  callbar() {
    const p=props(), call=shared(CALL), live=terminals().some(t=>t.address===p.terminal&&t.state==='live');
    const muted=terminals().find(t=>t.address===p.terminal)?.labels?.['call.muted']==='1', chat=p.mode==='chat';
    const saving=live&&(savingNow({terminal:p.terminal})||(call?.terminal===p.terminal&&call?.leaving));
    const stop=(_e,cx)=>cx.stop_propagation();
    const small=(id,label,bg,act)=>div().id(id).px(10).py(4).rounded(6).bg(bg).text_size(11).font_semibold().cursor_pointer().on_mouse_down('left',stop).on_click(act).child(label);
    return h_flex().size_full().px(12).gap(10).items_center().bg('#222429').text_color(C.text)
      .child(div().size(8).rounded(4).bg(live?(muted?'#d9454d':C.green):C.dim))
      .child(div().text_size(12).font_semibold().child(saving?'Saving…':chat?(live?'Chat':'Chat ended'):(live?'On call':'Call ended')))
      .child(div().flex_1().min_w(0).truncate().text_size(11).text_color(C.dim).child(p.title??''))
      .when(live&&!chat&&!saving, e=>e.child(small('callbar-mute', muted?'Unmute':'Mute', '#303339', ()=>exec('hc',['keys',p.terminal,'m']).catch(()=>{}))))
      .child(small('callbar-leave', saving?'End now':live?'Leave':'Close', '#d9454d', (_e,cx)=>cx.spawn(async ()=>{ if (live) await endCall(); else { if (call?.overlay) closeOverlay(call.overlay); if (p.overlay) closeOverlay(p.overlay); setShared(CALL,null); } })));
  }
}
