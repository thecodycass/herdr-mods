# Scratch Pad

Named notes in Herdr's side panel, with their own button next to Files and Changes. Each one is a Markdown file that agents can add to.

![Scratch Pad](preview.png)

## What you see

- A `Scratch Pad` button with a notepad icon, to the right of `Changes`. It's 26px high with 12px text, like the buttons beside it, and has the `selected` background while the panel is open.
- The panel has a 54px header: the note's name, which can be edited, then a `Markdown` button, a `Notes` menu, a `+` button and a `⋮` menu. Below the name is when the note last changed, like `Jan 2, 2026 2:40pm`.
- Below it is the note, in the terminal font. Long lines wrap.
- The `Notes` menu is 260px wide, with a search field above the list of notes, newest first.
- When text is selected in a terminal, an orange `Add to scratchpad` button floats at the pointer: 28px high, 12px bold white text on `#f97316`, with the notepad icon.

## How it behaves

- The button opens the panel in place of Files or Changes. Clicking it again closes the panel.
- Notes save 0.4 seconds after you stop typing, to `~/Documents/Scratchpad/<name>.md`. A new note gets its file once it has a name or some text.
- Pressing Enter in the name, or clicking away from it, renames the file. If another note has that name, a number is added.
- `Markdown` shows the note formatted, in Helvetica Neue, with Mermaid diagrams drawn in the theme's colors. Clicking it again goes back to editing. Changes made by agents show up in both.
- Search looks for every word in the name and the text, and lists matching names first. Enter opens the first one. Escape closes the menu.
- `⋮` has `Copy`, `Download` and `Remove`. Copy puts the text on the clipboard. Download asks for a folder, and adds a number to the name if it's taken there. Remove asks "Are you sure?", then moves the note to the Trash. A new note has no `⋮` until it's saved.
- Double-clicking the notes' header (not the name or a button) maximizes them: it hides whatever is beside the `panel` column in its row (`main`, or the Call layout's gallery) and resizes the panel to `weight: 1`. Double-clicking again shows those again and puts back the panel's earlier size, kept in `shared("panel.maximized")`, which the Files+ mod shares. Closing the panel while it's maximized does the same, so the terminals never stay hidden. A `max` on the panel caps how wide it gets, so the install steps remove it; the mod never rewrites the layout file.
- Cmd-Z and Cmd-Shift-Z undo and redo, including changes made by agents. Opening another note starts a new history.
- Changes made by other programs show up in the open note. Text added to the end is combined with what's being typed. If both sides changed the note in ways that can't be combined, what was typed is saved as another note.
- The last open note comes back after restarting Herdr. Every space shows the same notes, and remembers whether the panel was open.
- Selecting text in a terminal floats `Add to scratchpad` where the drag stopped, 0.35 seconds after the selection stops changing. Programs that track the mouse, such as Claude Code in full-screen mode, get a plain drag and draw their own highlight, so Herdr has no selection; holding Shift while dragging makes Herdr select instead. It doesn't take the keyboard. Clearing the selection, selecting something else or moving focus closes it.
- Clicking it copies the selection into a new note named after its first line, opens the panel on that note without taking the keyboard, and clears the selection. The text loses the indent every line shares, an agent's reply marker such as `⏺`, and the line breaks the agent added to fit the terminal. List items, headings, code and short lines keep their own lines.
- It doesn't show agents' status.

- **Find** (`find.js`, `find-bar.js`): Ctrl-F, Cmd-F or the magnifying glass in the header opens a bar under the header: a `Find` field (border `accent`, `blocked` when nothing matches), `3 of 12` or `No results`, `↑`, `↓` and `×`. Matching ignores case and takes the text literally. It starts at the first match after the cursor; Enter and Shift-Enter go to the next and previous one, round at either end; Escape closes it. While it's open, the text shows as numbered lines in the terminal font, wrapping at words, spaces made non-breaking so indents keep their width. Every match has `accent` at 28% behind it, the current one at 69%, and its line `hover`; the list scrolls to it with a `ScrollHandle`. At most 2,000 lines draw, around the current match. Closing puts the editor back with the current match selected and focused; clicking a line closes it with the cursor at that line's start. Herdr's editor only shows a selection while it has the keyboard, and the find field keeps the keyboard, so the matches are drawn rather than selected.
- Keys: the mod's `keys.json` binds `ctrl-f` and `cmd-f` to `scratchpad.find` in a `mod:scratchpad` section, so they work while the panel has the keyboard and Cmd-F still searches terminals. The panel listens with `nextCommand()`: `find` opens the bar, `find:<words>` opens it finding those words, and `find-next` and `find-previous` move. The panel tracks a focus handle and takes the keyboard when it's clicked, and also catches `ctrl-f` and `cmd-f` in `on_key_down`.
- **Replace**: a second row under the find field, `Replace with`, then `Replace` and `All`. Replace selects the current match in the editor and calls `replace`, then moves to the first match after what was put in, so replacing `a` with `aa` doesn't go round forever. All puts the whole text back with every match swapped, as one edit. Enter and Shift-Enter in that field do the same. Cmd-Z undoes either.
- A button that gets `find` passes it on through `shared("scratchpad.find")`.

## Built from

- `main.js`: draws the button when its props are `{ "part": "button" }`, the floating `Add to scratchpad` when they're `{ "part": "add" }`, and the notes when it has none. The tab row's button is always there, so it watches `focused().selection` and opens the floating one as a `window` overlay with `frame: "none"` at the pointer.
- `selection.js`: when the selection changed, tidying the copied text and joining lines back up, and the note's name. It imports nothing, so Node can test it.
- `notes.js`: saving, renaming, search and dates. `panel.js`: opening and closing the panel. They import nothing, so Node can test them.
- `preview.js`: the formatted view. `mermaid.js` is the same file as in [md-files](https://github.com/thecodycass/herdr-mods/tree/main/files-mod), and finds and colors the diagrams. It comes from [herdr-files-plus](https://github.com/jjongkwann/herdr-files-plus).
- `skills/scratchpad/SKILL.md`: tells agents where the notes are. It goes in `~/.claude/skills/scratchpad/` for Claude Code, and `~/.agents/skills/scratchpad/` for Codex, Grok and others.
- The layout needs two blocks:
  - The button. The `tabs` block goes in a row that takes over its size, followed by a 116px block with `{ "mod": "scratchpad", "props": { "part": "button" } }`.
  - The notes. A block with the id `scratchpad` and `{ "mod": "scratchpad" }` goes at the end of the `panel-body` stack.
- It runs `ls`, `mkdir`, `mv`, `cp`, `trash`, `date` and `node`, and reads and writes the notes folder. It doesn't use the network.

## Watch out

- `init` isn't given the layout's props. Read them with `props()`.
- Saving, renaming and opening run one at a time. Otherwise a rename can land on the wrong note.
- The editor has undo built in, but `set_value` clears it and moves the cursor. Put an agent's changes in with `replace`, and only use `set_value` to open a note.
- The menu opens when the mouse is pressed, not on click. Pressing outside the list closes it, so a click on the `Notes` button would open it again.
- Herdr's tab row only reopens panels listed in shared `workspace.panels`, so the button adds `scratchpad` to it.
- The button is drawn to match the `tabs` mod. The default layout now uses `sheet-tabs`, where its height and bottom line will look slightly different.
- Diagrams are drawn by `md-files/render.mjs`, so they need that mod installed, and Node. Without them, the note shows the diagram's source.
- `trash` comes with recent versions of macOS. Without it, Remove shows an error and the note stays.
- Herdr gives a mod the selected cells, not the text or where it is on screen. Read the text from the terminal's rows with `terminalRows`, joining rows it marks `wrapped`. Don't rely on `terminal.copy` and the clipboard: for a terminal on another machine the copy arrives too late. Keep it only as a fallback when the rows can't be read. The button goes at the pointer.
- Open the floating button as a `window`. A popup takes the keyboard, so typing to the agent would stop working.
- The floating button and the panel are separate copies. The button writes the note and sets shared `scratchpad.open`, and the panel opens what it names. Asks older than 10 seconds are ignored, so a panel that starts later doesn't reopen an old one.
- Windows isn't supported.

## Done when

- `npm test` passes, and `herdr-app check` passes for `scratchpad`.
- The button opens and closes the panel, and switches to it from Files.
- A note can be written, named, closed and found again by searching for a word in it.
- Ctrl-F with the notes clicked opens find; every match is highlighted, Enter steps through them, Replace and All change them, and Cmd-Z undoes that.
- A line added to the open note's file from a terminal shows up in the panel.
- A note with a Mermaid flowchart shows it drawn after clicking `Markdown`.
- Selecting an agent's wrapped reply and clicking `Add to scratchpad` opens a new note with whole sentences on one line each, and you can keep typing in the terminal.
