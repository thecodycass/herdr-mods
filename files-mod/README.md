# Files+ mod

Herdr's Files panel, made for reading and editing. Click **Edit** on any text file to change it, then press Cmd-S to save. Markdown files show formatted, with Mermaid diagrams drawn. Click a folder in the panel's header to browse anywhere, such as `~` to edit your `.zshrc`.

<img src="demo.gif" width="420" alt="Opening a code file in the Files panel, clicking Edit and saving a change, then editing a Markdown file and seeing it formatted">

- Works for files on your Mac and on machines connected to Herdr.
- The panel follows your terminal's folder. Click `~` or any folder above it in the header to go there, and **Follow terminal** to go back.
- Cmd-click a file an agent mentions in its terminal to open it here. Code files open at the line, as in `main.js:42`.
- Double-click the panel's header to fill the window, and double-click again to put it back. To let it fill the whole width, take the `"max"` line out of your layout's `panel` column.
- Press Ctrl-F or Cmd-F, or click the magnifying glass, to find words. In an open file every match is highlighted, and Enter and Shift-Enter go to the next and previous one. Escape closes it with the cursor on the match. On the file list it searches the whole folder: files whose name matches, then every line that does. Click one to open it at that line. In a git repo, ignored files are skipped.
- Keeps unsaved text when you go back, switch space or quit Herdr.
- If the file changed on disk while you were editing, it asks which version to keep.
- Draws flowchart, sequence, class, state, ER and XY diagrams. Other types show their source.

## Install

You need Herdr Desktop on a Mac. Large diagrams also need [Node](https://nodejs.org).

1. If you don't have this repo yet, get it:

   ```sh
   git clone https://github.com/thecodycass/herdr-mods.git ~/herdr-mods
   ```

2. Copy the mod into Herdr:

   ```sh
   cd ~/herdr-mods
   rsync -a --delete --exclude=image-viewer files-mod/mods/md-files/ ~/.config/herdr-app/mods/md-files/
   herdr-app check ~/.config/herdr-app/mods/md-files
   ```

3. Run `herdr-app status` to see which layout you use. If it's Herdr's own `main`, make a copy you can change. Herdr switches to it:

   ```sh
   herdr-app do layout.clone '{"name":"main","as":"my-main"}'
   ```

4. In your layout's file in `~/.config/herdr-app/layouts/`, change `"mod": "files"` to `"mod": "md-files"`. Leave `"id": "files"` as it is.

5. So Ctrl-F and Cmd-F find in the panel, add this mod's keys to `~/.config/herdr-app/keys.json`. Add the `"mod:md-files"` section from this folder's [`keys.json`](keys.json) next to the others. Leave the rest of the file as it is: Cmd-F still searches terminals.

To update the mod, run `git pull`, then the `rsync` line again.

## Change it

```sh
npm ci --ignore-scripts
npm test
```

[RECIPE.md](RECIPE.md) explains how the mod works. It's [Apache-2.0](LICENSE), because it builds on Herdr's own Files panel. Other code it uses is listed in [NOTICES.md](mods/md-files/NOTICES.md).
