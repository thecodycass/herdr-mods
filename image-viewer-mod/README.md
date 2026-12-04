# Image viewer mod

Click an image in Herdr's Files panel and it opens right there. Pinch to zoom, or turn on the color picker to copy a color's hex.

<img src="demo.gif" width="420" alt="Opening an image in the Files panel, zooming in, picking a color and copying its hex">

- Opens PNG, JPEG, WebP, GIF, BMP, TIFF, ICO, HEIC and AVIF files.
- Works for files on your Mac and on Linux or Mac machines connected to Herdr.

## Install

This adds to the [Markdown mod](../markdown-mod/README.md), so install that first. Then copy this one into Herdr:

```sh
cd ~/herdr-mods
rsync -a --delete image-viewer-mod/mods/md-files/image-viewer/ ~/.config/herdr-app/mods/md-files/image-viewer/
herdr-app check ~/.config/herdr-app/mods/md-files
```

To update the mod, run `git pull`, then the `rsync` line again.

## Change it

Run `npm test` to test a change. [RECIPE.md](RECIPE.md) explains how the mod works.
