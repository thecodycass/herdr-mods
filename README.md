# herdr-mods

Mods for my [Herdr](https://herdr.dev) IDE. Each mod has its own folder and its own section here.

- [Markdown mod](#markdown-mod): read and edit Markdown files in the side panel
- [Image viewer mod](#image-viewer-mod): view images and pick colors in the side panel
- [Scratch Pad mod](#scratch-pad-mod): take notes in the side panel
- [Questions mod](#questions-mod): see and answer what your agents have asked you

## Markdown mod

Open a Markdown file in Herdr's Files panel and it shows formatted, with Mermaid diagrams drawn. Switch to **Edit** to change the text, then press Cmd-S to save.

<img src="markdown-mod/demo.gif" width="420" alt="Opening a Markdown file in the Files panel, adding a step to its diagram, saving, and seeing the diagram redrawn">

- Works for files on your Mac and on machines connected to Herdr.
- Cmd-click a file an agent mentions in its terminal to open it here. Code files open at the line, as in `main.js:42`.
- Keeps unsaved text when you go back, switch space or quit Herdr.
- If the file changed on disk while you were editing, it asks which version to keep.
- Draws flowchart, sequence, class, state, ER and XY diagrams. Other types show their source.

### Install

You need Herdr Desktop on a Mac. Large diagrams also need [Node](https://nodejs.org).

1. Copy the mod into Herdr:

   ```sh
   git clone https://github.com/thecodycass/herdr-mods.git
   cd herdr-mods
   rsync -a --delete --exclude=image-viewer markdown-mod/mods/md-files/ ~/.config/herdr-app/mods/md-files/
   herdr-app check ~/.config/herdr-app/mods/md-files
   ```

2. Duplicate your layout. Herdr switches to the copy:

   ```sh
   herdr-app do layout.clone '{"name":"main","as":"my-main"}'
   ```

3. In `~/.config/herdr-app/layouts/my-main.json`, change `"mod": "files"` to `"mod": "md-files"`. Leave `"id": "files"` as it is.

Press `ctrl-shift-l` to switch layouts. To update the mod, run `git pull`, then the `rsync` line again.

### Change it

```sh
cd markdown-mod
npm ci --ignore-scripts
npm test
```

[RECIPE.md](markdown-mod/RECIPE.md) explains how it works. This mod is [Apache-2.0](markdown-mod/LICENSE), because it builds on Herdr's own Files panel. Other code it uses is listed in [NOTICES.md](markdown-mod/mods/md-files/NOTICES.md).

## Image viewer mod

Click an image in Herdr's Files panel and it opens right there. Pinch to zoom, or turn on the color picker to copy a color's hex.

<img src="image-viewer-mod/demo.gif" width="420" alt="Opening an image in the Files panel, zooming in, picking a color and copying its hex">

- Opens PNG, JPEG, WebP, GIF, BMP, TIFF, ICO, HEIC and AVIF files.
- Works for files on your Mac and on Linux or Mac machines connected to Herdr.

### Install

This adds to the Markdown mod, so [install that first](#install). If you already have it, run `git pull` and its `rsync` line again. Then, from the `herdr-mods` folder:

```sh
rsync -a --delete image-viewer-mod/mods/md-files/image-viewer/ ~/.config/herdr-app/mods/md-files/image-viewer/
herdr-app check ~/.config/herdr-app/mods/md-files
```

To update it, run `git pull`, then the `rsync` line again.

[RECIPE.md](image-viewer-mod/RECIPE.md) explains how it works. To test a change, run `npm test` in `image-viewer-mod`.

## Scratch Pad mod

Click **Scratch Pad**, next to Files and Changes, to take notes in the side panel. You see the same notes in every space.

<img src="scratchpad-mod/demo.gif" width="420" alt="Clicking the Scratch Pad button, writing a note, viewing a flowchart an agent added to it, and searching for another note">

- Notes save as you type, as Markdown files in `~/Documents/Scratchpad`.
- Click a note's name to change it. The date below it is when the note last changed.
- Click **Markdown** to see the note formatted, with Mermaid diagrams drawn. Click it again to edit. Diagrams need the [Markdown mod](#markdown-mod) and [Node](https://nodejs.org).
- Open **Notes** to search by name or by what's in them.
- Open the **⋮** menu to copy, download or remove a note. Removed notes go to the Trash.
- Press Cmd-Z to undo and Cmd-Shift-Z to redo, including what an agent changed.
- Ask an agent to add to your notes or look something up in them. What it adds shows up straight away, even while you're typing.

### Install

1. From the `herdr-mods` folder, copy the mod into Herdr:

   ```sh
   rsync -a --delete scratchpad-mod/mods/scratchpad/ ~/.config/herdr-app/mods/scratchpad/
   herdr-app check ~/.config/herdr-app/mods/scratchpad
   ```

2. If you don't have your own layout yet, duplicate Herdr's:

   ```sh
   herdr-app do layout.clone '{"name":"main","as":"my-main"}'
   ```

3. In `~/.config/herdr-app/layouts/my-main.json`, add the notes to the end of the `panel-body` block's `children`:

   ```json
   { "id": "scratchpad", "type": "block", "content": { "mod": "scratchpad" } }
   ```

4. For the button, put the `tabs` block inside a row. Move its `size` to the row, and keep everything else in it as it was:

   ```json
   {
     "id": "tab-row", "type": "row", "size": { "px": 42 }, "resizable": false,
     "children": [
       { "id": "tabs", "type": "block", "size": { "weight": 1 }, "content": { "mod": "tabs" }, "window_drag": true },
       { "id": "scratchpad-button", "type": "block", "size": { "px": 116 }, "content": { "mod": "scratchpad", "props": { "part": "button" } }, "window_drag": true }
     ]
   }
   ```

5. So agents can find your notes from any project, copy the skill. The first line is for Claude Code, and the second is for Codex, Grok and other agents that use the shared skills folder:

   ```sh
   rsync -a scratchpad-mod/skills/scratchpad/ ~/.claude/skills/scratchpad/
   rsync -a scratchpad-mod/skills/scratchpad/ ~/.agents/skills/scratchpad/
   ```

To update the mod, run `git pull`, then the `rsync` lines again.

[RECIPE.md](scratchpad-mod/RECIPE.md) explains how it works. To test a change, run `npm test` in `scratchpad-mod`.

## Questions mod

Agents often ask something and then carry on working, so the question scrolls away. Click **Questions**, next to Scratch Pad, to see what they're still waiting to hear from you. The number on the button is how many questions are open.

<img src="questions-mod/demo.gif" width="420" alt="Clicking the Questions button, reading an agent's question in its tab, and replying from the panel">

- Each agent with open questions has a tab. Under the tabs are its status, model and context size, and a **Go to agent** button.
- Reply in the box at the bottom. Enter sends, and Shift-Enter adds a line.
- With several questions, click the one you're answering. The agent is told which question your reply is for.
- A question is cleared when you reply straight after it. If the agent has already carried on, it stays until you answer it in the panel or click **Got it**.
- Works with Claude Code and Codex, on your Mac and on machines connected to Herdr. Other agents only show up when they're waiting on a menu or a permission.
- Only sentences that end in a question mark count, so "let me know which you prefer" is missed.

### Install

You need [Node](https://nodejs.org) on each machine your agents run on.

1. From the `herdr-mods` folder, copy the mod into Herdr:

   ```sh
   rsync -a --delete questions-mod/mods/agent-questions/ ~/.config/herdr-app/mods/agent-questions/
   herdr-app check ~/.config/herdr-app/mods/agent-questions
   ```

2. Set up your layout as in [steps 2 to 4 for Scratch Pad](#install-2), with these two blocks. You can have both mods. The first goes at the end of `panel-body`, and the second at the end of `tab-row`:

   ```json
   { "id": "agent-questions", "type": "block", "content": { "mod": "agent-questions" } }
   ```

   ```json
   { "id": "agent-questions-button", "type": "block", "size": { "px": 130 }, "content": { "mod": "agent-questions", "props": { "part": "button" } }, "window_drag": true }
   ```

To update the mod, run `git pull`, then the `rsync` line again.

[RECIPE.md](questions-mod/RECIPE.md) explains how it works. To test a change, run `npm test` in `questions-mod`.
