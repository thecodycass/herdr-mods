# md-files (Files+)

Herdr's Files panel, with an Edit switch for every text file, Markdown files shown formatted with Mermaid diagrams drawn, and a header path you click to browse other folders. It works for files on this computer and on other machines.

![md-files](preview.png)

## What you see

- The shipped Files panel (0.1.18): a 42px header, then the folder tree with Git marks. A file with unsaved text says `Unsaved` in `accent`.
- The header's right side shows the folder as a path: `~` inside the home folder, otherwise `/`, then each folder, separated by a dim `/`. Over four parts, it keeps the first and the last three with `…` between. Every part but the last is clicked to show that folder. While the panel shows a folder that isn't the terminal's, a 30px bar under the header says `Not following the terminal`, with a `Follow terminal` button in `accent`.
- An open text file adds a switch at the right of the header: `Markdown | Edit` for `.md`, `.markdown` and `.mdx`, `View | Edit` for other files. A `Save` button (`solid`) shows while there is unsaved text.
- **Markdown:** formatted text in Helvetica Neue (Herdr's interface font has no bold), with 16px side padding. Front matter shows as a YAML code block. Diagrams use the theme's colors, shrink to fit down to 60%, then scroll sideways. One that can't be drawn shows the reason and its source.
- **View:** other files in a read-only code editor, with syntax colors and line numbers, in the terminal font.
- **Edit:** an editor with line numbers in the terminal font. Markdown wraps long lines; other files don't.

## How it behaves

- Files open in Markdown or View, or in Edit when they have unsaved text. Switching keeps the place in the file.
- A folder picked in the header is kept until the terminal's folder changes or the person picks another terminal; then the panel follows the terminal again.
- Save or Cmd-S writes the file. Nothing saves by itself.
- Double-clicking the header (not the back arrow, a folder in the path or a button) maximizes the panel: `panel.js` hides whatever is beside the `panel` column in its row and resizes the panel to `weight: 1`. Double-clicking again shows those again at the panel's earlier size, kept in `shared("panel.maximized")`. The Scratch Pad mod has the same `panel.js` and shares that state, so either one puts it back. If the panel closes while it's maximized, what it covered comes back within a second. The layout file is never rewritten; a `max` on the panel caps how wide it gets.
- An open file follows changes on disk: at once on this computer, within 3 seconds on another machine while the window is active.
- If the file changed on disk while being edited, saving is refused and a bar offers `Keep mine` or `Use the file's`.
- Unsaved text survives going back, switching space and quitting. A `cd` in the terminal doesn't close a file with unsaved text.
- Files over 400,000 bytes are read-only.
- Cmd-clicking a file's path in a terminal opens it in this panel, including on another machine, where Herdr does nothing by itself. A path can be full, start with `~`, or be relative to the terminal's folder. Code files open at the line given. Files on this computer that aren't text open in their usual app.

- **Find** (`find.js`, `find-bar.js`): Ctrl-F, Cmd-F or the magnifying glass in the header, with a file open, opens a bar under the header: a `Find` field (border `accent`, `blocked` when nothing matches), `3 of 12` or `No results`, `↑`, `↓` and `×`. Matching ignores case and takes the text literally. It starts at the first match after the cursor; Enter and Shift-Enter go to the next and previous one, round at either end; Escape closes it. While it's open, the text shows as numbered lines in the terminal font, wrapping at words, spaces made non-breaking so indents keep their width. Every match has `accent` at 28% behind it, the current one at 69%, and its line `hover`; the list scrolls to it with a `ScrollHandle`. At most 2,000 lines draw, around the current match. A Markdown file shows its source while finding. Closing puts the editor back with the current match selected and focused; clicking a line closes it with the cursor at that line's start. Herdr's editor only shows a selection while it has the keyboard, and the find field keeps the keyboard, so the matches are drawn rather than selected.
- Keys: the mod's `keys.json` binds `ctrl-f` and `cmd-f` to `md-files.find` in a `mod:md-files` section, so they work while the panel has the keyboard and Cmd-F still searches terminals. The panel listens with `nextCommand()`: `find` opens the bar, `find:<words>` opens it finding those words, and `find-next` and `find-previous` move. The panel tracks a focus handle and takes the keyboard when it's clicked, and also catches `ctrl-f` and `cmd-f` in `on_key_down`.
- **Folder search** (`search.js`): on the file list, Ctrl-F or the magnifying glass opens a `Search files` field under the header in place of the path's room. 250 ms after typing stops, one `sh` script runs in the folder, on its machine: in a git repo `git ls-files -co --exclude-standard` and `git grep -I -n -i -F -z --untracked --exclude-standard -m 20`; elsewhere `find` and `grep -rIinF --null -m 20`, skipping `.git` and `node_modules`. Names that have every word come first, files named for it before those in a folder named for it, at most 100; then at most 200 matching lines, grouped by file, the words highlighted. Clicking a name opens the file; clicking a line opens it at that line. The back arrow returns to the results. Escape or `×` closes the search and shows the tree.

## Built from

- `main.js`: the shipped `files` mod, with the open file moved to `document.js`. It opens images with the [image viewer mod](../image-viewer-mod/RECIPE.md) when that's installed.
- `document.js`: reading, formatting, editing and the header controls for one open file. An editor can't switch read-only on and off, so View and Edit each have their own.
- `crumbs.js`: the folders in the header's path. It imports nothing, so Node can test it.
- `link.js`: handles the Cmd-click, and passes the file to the panel through shared `md-files.open`. `locate.js` finds the file's full path on its own machine, and Node can test it.
- `save.js`: saving, and unsaved text in `localStorage` by machine and full path. It imports nothing, so Node can test it.
- `mermaid.js`: splits out diagrams and turns the renderer's SVG into plain colors, which Herdr's image loader needs. From [herdr-files-plus](https://github.com/jjongkwann/herdr-files-plus).
- `mermaid.bundle.js`: beautiful-mermaid 1.1.3, built by `build/build.mjs`.
- `render.mjs`: draws one diagram, run with `node`.
- Programs it runs: `node`, `git`, `sh` and `hc`. It doesn't use the network, except through `hc` to your other machines.
- The layout block that shows `files` shows `md-files` instead, with the same block id.

## Watch out

- Herdr adds `md-files` to the layout's `link_handlers` the first time it sees the mod's link rules. `link.js` opens the block with the id `files` in the `panel-body` stack.
- An editor can't scroll to a line until it has been drawn.
- Herdr kills a mod task after about 500 ms of script. Drawing inside the mod stops working between 80 and 90 flowchart steps, so `node` draws. Without `node` on the PATH, that limit is back.
- Drawn diagrams go in `data/md-files/`. Writing under `mods/` reloads the mods.
- Saving to another machine uses `hc file edit --old=… --new=…`. With a space instead of `=`, text starting with `---` is refused.
- While saving to another machine, the file's text is briefly visible in this computer's process list.
- An empty file on another machine can't use `file edit`, so `sh` writes it. That fails above about 128,000 bytes, and the text stays unsaved.
- Diagrams drawn: flowchart, sequence, class, state, ER and XY.

## Done when

- `npm test` passes, and `herdr-app check` passes with no warning the shipped `files` mod doesn't also print.
- A file here and one on another machine each show formatted with a flowchart, and Cmd-S puts an edit on disk.
- A file changed by another program updates while being read, and asks which version to keep while being edited.
- Cmd-clicking a file's path in a terminal on another machine opens it in the panel.
- Unsaved text is still there after switching space and after quitting Herdr.
- A file that isn't Markdown opens read-only, and after Edit, Cmd-S saves it.
- Clicking `~` in the header shows the home folder, and `Follow terminal` goes back.
- Ctrl-F on the file list finds a file by name and by a word in it, here and on another machine; Ctrl-F in an open file highlights every match and Enter steps through them.
