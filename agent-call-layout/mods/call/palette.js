// The colors of the call's surfaces: the top bar, the tiles, the pane headers and the toolbar.
// A layout can pass `glass: true` to the call's blocks, so they let its background show through.
// Menus and dialogs always use the solid colors in meetings-ui.js, so they stay easy to read.
const SOLID = { top: '#191b1f', bar: '#222429', tile: '#292c32', line: '#363940', head: '#25282e', headLine: '#35383f', button: '#303339', buttonHover: '#3a3d44' };
const GLASS = { top: '#00000000', bar: '#00000000', tile: '#ffffff0d', line: '#ffffff1f', head: '#ffffff0a', headLine: '#ffffff1f', button: '#ffffff17', buttonHover: '#ffffff24' };

export function surfaces(glass) {
  return { ...(glass ? GLASS : SOLID) };
}
