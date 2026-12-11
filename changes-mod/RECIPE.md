# changes-plus (Changes+)

Herdr's Changes panel with find (Ctrl-F) in the diff, and a header you double-click to fill the window.

![changes-plus](preview.png)

## What you see

- The shipped Changes panel: a 42px header with `Changes`, the file count and the `+` and `−` totals; the changed files, each with its status letter and counts; the open file's diff in the terminal font, with line numbers, added lines tinted `ansi2` and removed lines `ansi1`; and the commit message with `Commit`.
- A magnifying glass at the right of the header, `selected` while find is open.
- **Find**: a bar under the header, `bg(raised)`: a `Find` field (border `accent`, `blocked` when nothing matches), `3 of 12` or `No results`, `↑`, `↓` and `×`. In the diff every match has `accent` at 25% behind it, and the current one 63%.

## How it behaves

- Ctrl-F, Cmd-F or the magnifying glass opens find with the keyboard in it; pressed again, it selects what's typed. Matching ignores case and takes the text literally, across the open file's diff lines, including `@@` lines.
- Enter and Shift-Enter go to the next and previous match, round at either end, and the diff scrolls the match's line to the middle. Escape or `×` closes it.
- Picking another file finds again in its diff; the count follows.
- Double-clicking the header (not the magnifying glass) maximizes the panel: `panel.js` hides whatever is beside the `panel` column in its row and resizes the panel to `weight: 1`. Double-clicking again shows those again at the panel's earlier size, kept in `shared("panel.maximized")`, which the Scratch Pad and Files+ mods share. If the panel closes while it's maximized, what it covered comes back within a second. A `max` on the panel caps how wide it gets.

## Built from

- `main.js`: the shipped `changes` mod (Apache-2.0). The diff's virtual list gets a `VirtualListScrollHandle`, so a match's line can be scrolled to with `scroll_to_item(line, "center")`. `setLines` also keeps the lines as one text and where each starts, for finding. Each line's text is drawn in pieces when it has matches.
- `find.js`: finding (every match, ignoring case), moving round, the count, and pieces for highlighting. It imports nothing, so Node can test it.
- `find-bar.js`: the find bar, shared with the Files+ and Scratch Pad mods.
- `panel.js`: maximizing, the same as in the Scratch Pad and Files+ mods. Mods can't import each other.
- `keys.json` (next to `mods/`): binds `ctrl-f` and `cmd-f` to `changes-plus.find` in a `mod:changes-plus` section, so Cmd-F still searches terminals. The panel listens with `nextCommand()`: `find` opens the bar, `find:<words>` opens it finding those words, and `find-next` and `find-previous` move. It also tracks a focus handle, takes the keyboard when clicked, and catches `ctrl-f` and `cmd-f` in `on_key_down`.
- Programs it runs: `git`, as the shipped mod does.
- The layout block that shows `changes` shows `changes-plus` instead, with the same block id.

## Watch out

- Without the `keys.json` section, Cmd-F goes to the terminal search; the magnifying glass still works.
- A plain `div` that's clicked doesn't take the keyboard, so the panel focuses its own handle on mouse down; otherwise Ctrl-F would go to the terminal.

## Done when

- `npm test` passes, and `herdr-app check` passes for `changes-plus`.
- In a repo with changes, Ctrl-F after clicking the panel opens find; typing a word highlights it in the diff; Enter scrolls to each match.
- Double-clicking the header fills the window, and again puts it back.
- Committing still works.
