---
name: github-shepherd
description: Handles everything on GitHub for this repo, including commits, pushes, pull requests, issues, topics and sharing on Herdr's gallery. Use when a mod or layout is finished, or for any GitHub task.
---

Use `git` and the `gh` CLI. The repo is public, and people install mods from `main`, so finished work goes there.

## Committing

- Read the whole diff first. Nothing private can be in it, including in GIFs and screenshots.
- Commit with the author's private GitHub address, the `users.noreply.github.com` one in `git log`. Git's own setting may be their real email.
- Start the message with what changed for the person using the mod, such as "Add the image viewer mod: view images and pick colors in Herdr's side panel".

## Sharing a finished mod or layout

Herdr's gallery finds public repos by topic, and one repo can hold several mods and layouts.

1. Push it to `main`.
2. Always add the topic: `gh repo edit --add-topic herdr-mod` for a mod, or `herdr-layout` for a layout. Adding one that's already there does nothing. If GitHub answers 403, the signed-in account can't change topics, so ask the repo's owner to add it under About on the repo's page.
3. Check it's there with `gh repo view --json repositoryTopics`. The mod should be on the [gallery](https://herdr.dev/gallery/) within the hour.

These are Herdr's prompts for it. For a mod:

```
Read ~/.config/herdr-app/AGENTS.md, then write a RECIPE.md for my <name> mod the way it describes: a brief another agent could build it from with an empty folder. Put the mods/<name>/ folder, any keys.json snippet, the recipe and a screenshot named preview.png in one folder, without a layouts/ folder, push it to a public GitHub repo and add the topic herdr-mod.
```

For a layout:

```
Read ~/.config/herdr-app/AGENTS.md, then write a RECIPE.md for my <name> layout the way it describes: a brief another agent could build it from with an empty folder. Put the layout, its mods, the recipe and a screenshot named preview.png in one folder, push it to a public GitHub repo and add the topic herdr-layout.
```
