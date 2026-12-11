# Liquid Glass layout

Herdr's main layout restyled as dark glass panels floating over a blurred orange and teal swirl.

![Liquid Glass](preview.png)

## What you see

- A background picture, `backgrounds/liquid-glass.jpg` (3200×2000): dark orange and teal streaks on near-black, with flecks of gold, already blurred.
- Four panels with 6px between them and around the window: the sidebar, the tab bar, the panes, and the Files and Changes panel. Each panel is `#070a10` at 60% (`#070a1099`), with 8px corners and a 1px `#ffffff1f` edge.
- Panes have the same corners and edge and are see-through themselves; terminals are at 50% (`terminal_opacity: 0.5`). The pane you're in has an orange (`accent`) edge.
- Orange `#f08a2c` for the accent and the cursor. The selected space or agent is orange at 28% (`#f08a2c47`).
- Grey text: `dim` `#c6ccd6` and `muted` `#d8dce3`.

## Built from

- `layouts/liquid-glass.json`: Herdr's shipped `main` layout (Apache-2.0), with:
  - root: `background: {image: "backgrounds/liquid-glass.jpg", fit: "cover"}`, `padding: 6`, `gap: 6`, `theme: "liquid-glass"`, `terminal_opacity: 0.5`, `traffic_lights: [18, 22]` (6px further in, for the padding), `title` and `preview`.
  - root `colors`: `chrome` and `canvas` fully transparent, so the shipped mods' own backgrounds don't stack on the panels; `background` `#0a0d1459` and `surface` `#0c0e1640`, for the Files and Changes panel's own background; `raised` and `hover` white at 8–9%; `selected`, `accent`, `border`, `dim` and `muted` as above.
  - `sidebar`, `tabs` and `panel`: `background: "#070a1099"`, `radius: 8`, `border: {width: 1, color: "border"}`. `panel` also has `padding: 0`.
  - `work` and `work-body`: `gap: 6`. The `sheet-left-margin`, `sheet-right-margin` and `work-bottom` spacers are gone, since the root's padding does their job.
  - `sheet`: no `background`, `corners` or `divider`; `gap: 6`.
  - `main`'s pane style: `background` transparent, `radius: 8`, `gap: 6`, `border` as the panels, `focus: {width: 1, color: "accent"}`.
  - The `pane_gaps` option is gone: its choices set solid backgrounds that would cover the glass.
- `themes/liquid-glass.json`: the terminal colors, on a `#070a10` background.
- `backgrounds/liquid-glass.jpg`: an SVG drawn for this layout (bezier ribbons in orange and teal gradients through `feTurbulence` and `feDisplacementMap` for the marbling, blurred teal shapes for the smoke, and small gold dots), rendered in Chrome with `blur(19.8px) saturate(160%) brightness(1.2)`.
- `layouts/liquid-glass.png`: the picture Settings shows for the layout.

## To give your own layout this look

Copy the root's `background`, `padding`, `gap`, `theme`, `colors` and `terminal_opacity`. Then give each part you want as a panel the panel `background`, `radius` and `border`, give the panes the pane style above, and take out solid backgrounds, `corners` and dividers between them.

## Watch out

- Herdr can't blur its own background, so the blur is in the picture. `window_blur` would blur your desktop instead, and the picture covers that.
- Herdr's `corners` don't work on see-through backgrounds, so the panels use `radius`.
- A mod that paints `chrome`, `canvas` or `background` itself draws over the glass. Keep those colors see-through, or the panels get darker where the mods are.
- The grey text has to read over the brightest part of the swirl. `npm test` checks it reaches 4.5:1 there.

## Done when

- `npm test` passes.
- Switching to Liquid Glass shows the swirl in the gaps and through the panels, and every panel's text is easy to read.
- Splitting a pane shows both panes as glass, with the orange edge on the one you're in.
