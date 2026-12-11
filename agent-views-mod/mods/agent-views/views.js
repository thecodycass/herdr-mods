// Which layout each button opens, and where Back returns to.
export const VIEWS = {
  call: { layout: "call", label: "Agent Call", icon: "call" },
  board: { layout: "board", label: "Agent Board", icon: "board" },
  back: { layout: null, label: "Back", icon: "back" },
};

export const HOME = "my-main";
export const BACK_KEY = "agent-views.back";
const VIEW_LAYOUTS = Object.values(VIEWS).map(v => v.layout).filter(Boolean);

// The layout a click on `part` should switch to, and what Back should remember.
// `current` is the layout on screen, `saved` the one Back remembers, `available`
// the layouts that exist.
export function plan(part, current, saved, available = []) {
  const view = VIEWS[part];
  if (!view) return null;
  if (part === "back") {
    const target = saved && available.includes(saved) && !VIEW_LAYOUTS.includes(saved) ? saved
      : available.includes(HOME) ? HOME : (available.find(l => !VIEW_LAYOUTS.includes(l)) ?? HOME);
    return { target, remember: saved };
  }
  // Coming from your own layout, remember it. Moving between Call and Board, keep what's remembered.
  const remember = current && !VIEW_LAYOUTS.includes(current) ? current : saved;
  return { target: view.layout, remember };
}
