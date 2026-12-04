# Scratch Pad

Named notes in Herdr's side panel, with their own button next to Files and Changes. Each one is a Markdown file that agents can add to.

![Scratch Pad](preview.png)

## What you see

- A `Scratch Pad` button with a notepad icon, to the right of `Changes`. It's 26px high with 12px text, like the buttons beside it, and has the `selected` background while the panel is open.
- The panel has a 54px header: the note's name, which can be edited, then a `Markdown` button, a `Notes` menu, a `+` button and a `⋮` menu. Below the name is when the note last changed, like `Jan 2, 2026 2:40pm`.
- Below it is the note, in the terminal font. Long lines wrap.
- The `Notes` menu is 260px wide, with a search field above the list of notes, newest first.

## How it behaves

- The button opens the panel in place of Files or Changes. Clicking it again closes the panel.
- Notes save 0.4 seconds after you stop typing, to `~/Documents/Scratchpad/<name>.md`. A new note gets its file once it has a name or some text.
- Pressing Enter in the name, or clicking away from it, renames the file. If another note has that name, a number is added.
- `Markdown` shows the note formatted, in Helvetica Neue, with Mermaid diagrams drawn in the theme's colors. Clicking it again goes back to editing. Changes made by agents show up in both.
- Search looks for every word in the name and the text, and lists matching names first. Enter opens the first one. Escape closes the menu.
- `⋮` has `Copy`, `Download` and `Remove`. Copy puts the text on the clipboard. Download asks for a folder, and adds a number to the name if it's taken there. Remove asks "Are you sure?", then moves the note to the Trash. A new note has no `⋮` until it's saved.
- Cmd-Z and Cmd-Shift-Z undo and redo, including changes made by agents. Opening another note starts a new history.
- Changes made by other programs show up in the open note. Text added to the end is combined with what's being typed. If both sides changed the note in ways that can't be combined, what was typed is saved as another note.
- The last open note comes back after restarting Herdr. Every space shows the same notes, and remembers whether the panel was open.
- It doesn't show agents' status.

## Built from

- `main.js`: draws the button when its props are `{ "part": "button" }`, and the notes when it has none.
- `notes.js`: saving, renaming, search and dates. `panel.js`: opening and closing the panel. They import nothing, so Node can test them.
- `preview.js`: the formatted view. `mermaid.js` is the same file as in [md-files](https://github.com/thecodycass/herdr-mods/tree/main/markdown-mod), and finds and colors the diagrams. It comes from [herdr-files-plus](https://github.com/jjongkwann/herdr-files-plus).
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
- Windows isn't supported.

## Done when

- `npm test` passes, and `herdr-app check` passes for `scratchpad`.
- The button opens and closes the panel, and switches to it from Files.
- A note can be written, named, closed and found again by searching for a word in it.
- A line added to the open note's file from a terminal shows up in the panel.
- A note with a Mermaid flowchart shows it drawn after clicking `Markdown`.
