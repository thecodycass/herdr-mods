# herdr-mods

Custom mods and layouts that make the [Herdr](https://herdr.dev) desktop app nicer to use. The `shepherd` agent (`.claude/agents/shepherd.md`) manages this repo.

Before working on a mod, read `~/.config/herdr-app/AGENTS.md`. Herdr writes it, and it covers how mods and layouts work and how to change them safely.

## Folders

Each mod or layout gets its own folder at the top of the repo, and everything it needs stays in there. Herdr's gallery requires `mods/`, `RECIPE.md` and `preview.png`, so every mod has them:

```
<name>-mod/
  mods/<name>/    the mod, as it's installed in ~/.config/herdr-app/mods/
  test/           its tests, run with `npm test`
  README.md       what it does, the GIF, and how to install it
  RECIPE.md       how to build it from scratch
  demo.gif        how to open it and what it does
  preview.png     a screenshot for the gallery
```

A layout's folder is `<name>-layout/`. It also has `layouts/<name>.json`, and `mods/` holds the mods it uses.

Herdr only lets a mod load files from its own folder. So an add-on to another mod goes in `mods/<that mod>/<add-on>/`, and its recipe says to install the other mod first. `image-viewer-mod` is an example.

A mod that starts as a copy of one of Herdr's own needs Herdr's Apache-2.0 `LICENSE` in its folder, like `markdown-mod`.

## Finishing a mod or layout

1. Test it with the `test-shepherd` skill. Run `herdr-app check` on each mod and try it in the app.
2. Record `demo.gif` with the `gif-shepherd` skill. Every mod needs one.
3. Write its `README.md`, with what it does, the GIF and the install steps. Then add it to the main `README.md`, with one line on what it does, a link to its `README.md`, and a prompt people can paste to their agent to install it. Keep GIFs and commands out of the main one.
4. Push it and share it on the [gallery](https://herdr.dev/gallery/) with the `github-shepherd` skill.
