# Changes+ mod

Herdr's Changes panel, with find. Press **Ctrl-F** to find words in a file's changes: every match is highlighted and the diff scrolls to each one. Double-click the panel's header to fill the window.

<img src="demo.gif" width="420" alt="Opening the Changes panel, pressing Ctrl-F to find a word in a file's changes, stepping through the highlighted matches, then double-clicking the header to fill the window">

- Everything Herdr's Changes panel does still works: the changed files with their counts, each file's diff, and committing.
- Press Ctrl-F or Cmd-F, or click the magnifying glass, to find in the open file's changes. Press Enter for the next match and Shift-Enter for the one before, and Escape to close it.
- Matching ignores case. The current match is brighter than the others.
- Double-click the panel's header to fill the window, and double-click again to put it back. To let it fill the whole width, take the `"max"` line out of your layout's `panel` column. The Scratch Pad and Files+ do the same, and any of them puts it back.

## Install

You need Herdr Desktop on a Mac.

1. If you don't have this repo yet, get it:

   ```sh
   git clone https://github.com/thecodycass/herdr-mods.git ~/herdr-mods
   ```

2. Copy the mod into Herdr:

   ```sh
   cd ~/herdr-mods
   rsync -a --delete changes-mod/mods/changes-plus/ ~/.config/herdr-app/mods/changes-plus/
   herdr-app check ~/.config/herdr-app/mods/changes-plus
   ```

3. Run `herdr-app status` to see which layout you use. If it's Herdr's own `main`, make a copy you can change. Herdr switches to it:

   ```sh
   herdr-app do layout.clone '{"name":"main","as":"my-main"}'
   ```

4. In your layout's file in `~/.config/herdr-app/layouts/`, change `"mod": "changes"` to `"mod": "changes-plus"`. Leave `"id": "changes"` as it is, so the Changes button in the tab row still opens it.

5. So Ctrl-F and Cmd-F find in the panel, add this mod's keys to `~/.config/herdr-app/keys.json`. Add the `"mod:changes-plus"` section from this folder's [`keys.json`](keys.json) next to the others. Leave the rest of the file as it is: Cmd-F still searches terminals.

To update the mod, run `git pull`, then the `rsync` line again.

## Change it

```sh
npm test
```

[RECIPE.md](RECIPE.md) explains how the mod works. It's [Apache-2.0](LICENSE), because it's a copy of Herdr's own Changes panel.
