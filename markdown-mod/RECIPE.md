# md-files

Herdr's Files panel, with Markdown files shown formatted, Mermaid diagrams drawn, and a switch to edit the file as plain text. It works for files on this computer and on other machines.

![md-files](preview.png)

## What you see

- The shipped Files panel (0.1.18): a 42px header, then the folder tree with Git marks. A file with unsaved text says `Unsaved` in `accent`.
- A `.md`, `.markdown` or `.mdx` file adds a `Markdown | Edit` switch at the right of the header, and a `Save` button (`solid`) while there is unsaved text. Other files look as they do in the shipped panel.
- **Markdown:** formatted text in Helvetica Neue (Herdr's interface font has no bold), with 16px side padding. Front matter shows as a YAML code block. Diagrams use the theme's colors, shrink to fit down to 60%, then scroll sideways. One that can't be drawn shows the reason and its source.
- **Edit:** a wrapping Markdown editor with line numbers, in the terminal font.

## How it behaves

- Files open in Markdown, or in Edit when they have unsaved text.
- Save or Cmd-S writes the file. Nothing saves by itself.
- An open file follows changes on disk: at once on this computer, within 3 seconds on another machine while the window is active.
- If the file changed on disk while being edited, saving is refused and a bar offers `Keep mine` or `Use the file's`.
- Unsaved text survives going back, switching space and quitting. A `cd` in the terminal doesn't close a file with unsaved text.
- Files over 400,000 bytes are read-only.
- Cmd-clicking a file's path in a terminal opens it in this panel, including on another machine, where Herdr does nothing by itself. A path can be full, start with `~`, or be relative to the terminal's folder. Code files open at the line given. Files on this computer that aren't text open in their usual app.

## Built from

- `main.js`: the shipped `files` mod, with the open file moved to `document.js`. It opens images with the [image viewer mod](../image-viewer-mod/RECIPE.md) when that's installed.
- `document.js`: reading, formatting, editing and the header controls for one open file.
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
