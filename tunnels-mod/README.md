# Tunnels mod

See websites and servers running on your other machines, without looking after `ssh` commands in terminal tabs. Cmd-click a `localhost` link in a terminal on another machine, and it opens in your Mac's browser.

<img src="demo.gif" width="420" alt="Cmd-clicking a localhost link, seeing where each tunnel goes, disconnecting one, and pasting an ssh command">

- Click **Tunnels** to see where each tunnel goes. Open its page or disconnect it from there. Tunnels you started yourself are listed too, with the tab they're in.
- It tells you when a tunnel is paused, or when nothing is running at the other end.
- If a port is already in use on your Mac, the next free one is used. The list shows which.
- You can also paste an `ssh -L` command. It shows what the command would open before you connect.
- A tunnel can drop when your Mac sleeps. Click the link again to reopen it.

## Safety

- A pasted command never runs. Only the machine and ports are read from it, and a command with anything else that matters in it is refused.
- Tunnels can only be reached from your Mac, not from your network.
- It only connects to machines your Mac already knows, and never asks for or stores a password.
- If you're logged in to a machine over `ssh`, that isn't listed, so you can't disconnect it by mistake.

A page opened through a tunnel comes from the other machine, so only click links from machines you trust.

## Install

You need Herdr Desktop on a Mac. Links work for machines added to Herdr over ssh, with a key and not a password.

1. If you don't have this repo yet, get it:

   ```sh
   git clone https://github.com/thecodycass/herdr-mods.git ~/herdr-mods
   ```

2. Copy the mod into Herdr:

   ```sh
   cd ~/herdr-mods
   rsync -a --delete tunnels-mod/mods/tunnels/ ~/.config/herdr-app/mods/tunnels/
   herdr-app check ~/.config/herdr-app/mods/tunnels
   ```

3. Run `herdr-app status` to see which layout you use. If it's Herdr's own `main`, make a copy you can change. Herdr switches to it:

   ```sh
   herdr-app do layout.clone '{"name":"main","as":"my-main"}'
   ```

4. Add the button. If your layout has a `tab-row`, put this at the end of its `children`:

   ```json
   { "id": "tunnels-button", "type": "block", "size": { "px": 116 }, "content": { "mod": "tunnels" }, "window_drag": true }
   ```

   If it doesn't, replace the `tabs` block with this row. Give the row the `size` your `tabs` block had, and keep that block's own `content`:

   ```json
   {
     "id": "tab-row", "type": "row", "size": { "px": 46 }, "resizable": false,
     "children": [
       { "id": "tabs", "type": "block", "size": { "weight": 1 }, "content": { "mod": "sheet-tabs" }, "window_drag": true },
       { "id": "tunnels-button", "type": "block", "size": { "px": 116 }, "content": { "mod": "tunnels" }, "window_drag": true }
     ]
   }
   ```

   To put the button in a bar at the bottom of the window instead, give it `"props": { "place": "bottom" }` so its list opens upward.

To update the mod, run `git pull`, then the `rsync` line again.

## Change it

Run `npm test` to test a change. [RECIPE.md](RECIPE.md) explains how the mod works.
