# Scratch Pad mod

Click **Scratch Pad**, next to Files and Changes, to take notes in the side panel. You see the same notes in every space.

<img src="demo.gif" width="420" alt="Clicking the Scratch Pad button, writing a note, viewing a flowchart an agent added to it, and searching for another note, then selecting an agent's reply in a terminal and clicking Add to scratchpad to make it a new note">

- Notes save as you type, as Markdown files in `~/Documents/Scratchpad`.
- Select text in a terminal and click **Add to scratchpad**, which floats beside it, to put the text in a new note. It works in terminals on your other machines too. Some programs, like Claude Code in full-screen mode, use the mouse themselves. In those, hold Shift while you drag so the button shows up.
- Click **+** to start a new note, and type in it to edit it. Click a note's name to change it. The date below it is when the note last changed.
- Double-click the top of the notes to fill the window, and double-click again to put them back.
- Click **Markdown** to see the note formatted, with Mermaid diagrams drawn. Click it again to edit.
- Open **Notes** to search by name or by what's in them.
- Open the **⋮** menu to copy, download or remove a note. Removed notes go to the Trash.
- Press Cmd-Z to undo and Cmd-Shift-Z to redo, including what an agent changed.
- Ask an agent to add to your notes or look something up in them. What it adds shows up straight away, even while you're typing.

## Install

You need Herdr Desktop on a Mac. Diagrams also need [Node](https://nodejs.org) and the [Files+ mod](../files-mod/README.md).

1. If you don't have this repo yet, get it:

   ```sh
   git clone https://github.com/thecodycass/herdr-mods.git ~/herdr-mods
   ```

2. Copy the mod into Herdr:

   ```sh
   cd ~/herdr-mods
   rsync -a --delete scratchpad-mod/mods/scratchpad/ ~/.config/herdr-app/mods/scratchpad/
   herdr-app check ~/.config/herdr-app/mods/scratchpad
   ```

3. Run `herdr-app status` to see which layout you use. If it's Herdr's own `main`, make a copy you can change. Herdr switches to it:

   ```sh
   herdr-app do layout.clone '{"name":"main","as":"my-main"}'
   ```

4. In your layout's file in `~/.config/herdr-app/layouts/`, add the notes to the end of the `panel-body` block's `children`:

   ```json
   { "id": "scratchpad", "type": "block", "content": { "mod": "scratchpad" } }
   ```

   So the notes can fill the window, take the `"max"` line out of the `panel` column that holds `panel-body`. Herdr's `main` layout has `"max": 900`, which would stop them short.

5. Add the button. If your layout has a `tab-row`, put this at the end of its `children`:

   ```json
   { "id": "scratchpad-button", "type": "block", "size": { "px": 116 }, "content": { "mod": "scratchpad", "props": { "part": "button" } }, "window_drag": true }
   ```

   If it doesn't, replace the `tabs` block with this row. Give the row the `size` your `tabs` block had, and keep that block's own `content`:

   ```json
   {
     "id": "tab-row", "type": "row", "size": { "px": 46 }, "resizable": false,
     "children": [
       { "id": "tabs", "type": "block", "size": { "weight": 1 }, "content": { "mod": "sheet-tabs" }, "window_drag": true },
       { "id": "scratchpad-button", "type": "block", "size": { "px": 116 }, "content": { "mod": "scratchpad", "props": { "part": "button" } }, "window_drag": true }
     ]
   }
   ```

6. So agents can find your notes from any project, copy the skill. The first `rsync` line is for Claude Code, and the second is for Codex, Grok and other agents that use the shared skills folder:

   ```sh
   mkdir -p ~/.claude/skills ~/.agents/skills
   rsync -a scratchpad-mod/skills/scratchpad/ ~/.claude/skills/scratchpad/
   rsync -a scratchpad-mod/skills/scratchpad/ ~/.agents/skills/scratchpad/
   ```

To update the mod, run `git pull`, then the `rsync` lines again.

## Change it

Run `npm test` to test a change. [RECIPE.md](RECIPE.md) explains how the mod works.
