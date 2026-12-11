# Liquid Glass layout

A dark glass look for Herdr. The sidebar, tab bar, terminals and side panel float as separate dark glass panels, with small gaps between them, over a swirl of orange and teal. The pane you're in gets an orange edge.

<img src="demo.gif" width="420" alt="Herdr's standard look, then the same window switched to Liquid Glass: dark see-through panels over a blurred orange and teal swirl, then a split terminal with an orange edge on the pane in use">

- It's Herdr's own main layout with a new look: the spaces and agents sidebar, tabs, split panes, and the Files and Changes panel all work as usual.
- The panels are dark enough to read on, and the swirl shows through them and in the gaps.
- Grey text is brighter than in Herdr's usual themes, so it stays readable on the glass.
- The background is a picture that comes with the layout, so it looks the same whatever your desktop is.

## Install

You need Herdr Desktop on a Mac.

1. If you don't have this repo yet, get it:

   ```sh
   git clone https://github.com/thecodycass/herdr-mods.git ~/herdr-mods
   ```

2. Copy the layout, its theme and its background into Herdr:

   ```sh
   cd ~/herdr-mods/liquid-glass-layout
   mkdir -p ~/.config/herdr-app/backgrounds
   cp layouts/liquid-glass.json layouts/liquid-glass.png ~/.config/herdr-app/layouts/
   cp themes/liquid-glass.json ~/.config/herdr-app/themes/
   cp backgrounds/liquid-glass.jpg ~/.config/herdr-app/backgrounds/
   ```

3. Switch to it in Settings, or run:

   ```sh
   herdr-app do layout.switch '{"name":"liquid-glass"}'
   ```

Ctrl-Shift-L switches between your layouts, so you can always go back.

To update it, run `git pull`, then step 2 again.

## Change it

```sh
npm test
```

[RECIPE.md](RECIPE.md) explains how it's made and how to make your own layout look like this. It's [Apache-2.0](LICENSE), because it starts from Herdr's own main layout.
