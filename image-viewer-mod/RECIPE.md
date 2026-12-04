# image-viewer

Shows images in the `md-files` panel, with pinch-to-zoom and a color picker.

![Image viewer](preview.png)

This is an add-on to [md-files](https://github.com/thecodycass/herdr-mods/tree/main/markdown-mod), so install that first. Then copy `mods/md-files/image-viewer/` into the installed `md-files` folder. Don't rename `md-files` or install this as a separate mod, because it only works from there.

## How it behaves

- Opens PNG, JPEG, WebP, GIF, BMP, TIFF, ICO, HEIC and AVIF files. SVG files still open as text.
- An image starts fitted to the panel, never larger than its own size. Pinching zooms toward the pointer, up to 3,200%. Two-finger scroll moves a zoomed image. Clicking the percentage fits it again.
- The eyedropper shows the hex under the pointer. A click keeps that color and shows `Copy`. Another click on the image picks again.
- Colors are sRGB, as a browser shows them. A partly transparent pixel gives an 8-digit hex.
- An open image doesn't follow changes on disk. Open it again to see them.

## Built from

- `md-files/image-viewer/viewer.js`: loading, drawing and the header controls for one open image. It has the methods `md-files` calls on its own `OpenFile`.
- `md-files/image-viewer/pixels.js`: zoom positions and color lookup. It imports nothing, so Node can test it.
- `md-files/main.js` imports `./image-viewer/viewer.js` if it's there, and opens images with it.
- Programs it runs: `sh`, `sips` (part of macOS), and `hc` for files on other machines.

## Watch out

- Herdr only lets a mod import files from its own folder, so this is installed inside `md-files`.
- `image()` only loads files from Herdr's folder, so each image is copied to `data/image-viewer/` and the copy is deleted when the image closes. Copies left by quitting Herdr go after a day or two, when another image opens.
- `image()` draws nothing for a file over 16 MB, and reports no error. Larger images are shown through a PNG or JPEG copy.
- `fs.readFile` refuses files over 64 MB, so photos over about 22 megapixels are shrunk to 4,000 pixels.
- `on_size_change` only fires when the size changes. Each image needs its own element id, or one that replaces another never learns its size.
- Other machines need `cat`, so Windows machines don't work.

## Done when

- `npm test` passes, and `herdr-app check` passes for `md-files`.
- A PNG, a JPEG and a WebP on this computer, and an image on another machine, each open in the panel.
- Pinching keeps the spot under the pointer still.
- The copied hex matches the color in the image.
