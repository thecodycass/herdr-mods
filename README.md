# herdr-mods

Mods for my [Herdr](https://herdr.dev) IDE. Each mod has its own folder and its own section here.

- [Markdown mod](#markdown-mod): read and edit Markdown files in the side panel
- [Image viewer mod](#image-viewer-mod): view images and pick colors in the side panel

## Markdown mod

Open a Markdown file in Herdr's Files panel and it shows formatted, with Mermaid diagrams drawn. Switch to **Edit** to change the text, then press Cmd-S to save.

<img src="markdown-mod/demo.gif" width="420" alt="Opening a Markdown file in the Files panel, adding a step to its diagram, saving, and seeing the diagram redrawn">

- Works for files on your Mac and on machines connected to Herdr.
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
