# Playwright Live mod

Click **Playwright Live**, next to Files and Changes, to watch the browsers your agents use with Playwright. Each one shows as a live picture in the side panel, with the agent's name, its machine and the page it's on. It's handy for checking that an agent testing your app is looking at the right thing.

- Pictures update about once a second, from this computer and from machines connected to Herdr.
- Click a picture to show only that one, bigger. Click it again, or **Show all**, to go back.
- Double-click the panel's header to fill the window, and double-click again to put it back.
- It only watches. It never clicks, types or changes what the agent is doing.
- A number beside the button shows how many agents are using a browser, so you can see when to look without opening the panel. An agent with several browsers counts once.
- While the panel is closed it only counts browsers, every 2 seconds, and takes no pictures.

Agents that run their tests through Claude Code's subagents share their session's browser, so you see one picture per session.

## Install

You need Herdr Desktop on a Mac, and [Node](https://nodejs.org) 22 or later on each machine whose browsers you want to see. Other machines are reached over `ssh`, the same way Herdr reaches them, so `ssh <machine>` has to work without a password prompt.

1. If you don't have this repo yet, get it:

   ```sh
   git clone https://github.com/thecodycass/herdr-mods.git ~/herdr-mods
   ```

2. Copy the mod into Herdr:

   ```sh
   cd ~/herdr-mods
   rsync -a --delete playwright-live-mod/mods/playwright-live/ ~/.config/herdr-app/mods/playwright-live/
   herdr-app check ~/.config/herdr-app/mods/playwright-live
   ```

3. Run `herdr-app status` to see which layout you use. If it's Herdr's own `main`, make a copy you can change. Herdr switches to it:

   ```sh
   herdr-app do layout.clone '{"name":"main","as":"my-main"}'
   ```

4. In your layout's file in `~/.config/herdr-app/layouts/`, add the panel to the end of the `panel-body` block's `children`:

   ```json
   { "id": "playwright-live", "type": "block", "content": { "mod": "playwright-live" } }
   ```

   And the button to your `tab-row`'s `children` (see the [Scratch Pad's README](../scratchpad-mod/README.md) if you don't have a `tab-row`):

   ```json
   { "id": "playwright-live-button", "type": "block", "size": { "px": 140 }, "content": { "mod": "playwright-live", "props": { "part": "button" } }, "window_drag": true }
   ```

   So the panel can fill the window, take the `"max"` line out of the `panel` column.

5. Let Playwright's browsers be watched. On each machine your agents test on, add a settings file:

   ```sh
   mkdir -p ~/.config/playwright-mcp
   echo '{"browser":{"launchOptions":{"args":["--remote-debugging-port=0"]}}}' > ~/.config/playwright-mcp/watchable.json
   ```

   Then add `--config ~/.config/playwright-mcp/watchable.json` (with your home folder written out) to the Playwright MCP server's arguments. For Claude Code, `claude mcp get playwright` shows them, and you can remove the server and add it back with the extra argument using `claude mcp add-json`. Back up `~/.claude.json` first.

   This makes each browser open a debugging port on `127.0.0.1`, which only that machine can reach. Agents started before this change keep browsers that can't be watched; they show once those agents restart.

To update the mod, run `git pull`, then the `rsync` line again.

## Change it

Run `npm test` to test a change. [RECIPE.md](RECIPE.md) explains how the mod works.
