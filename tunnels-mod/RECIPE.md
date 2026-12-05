# Tunnels

A button that lists the ssh tunnels on your Mac, and opens `localhost` links from other machines' terminals through new ones.

![Tunnels](preview.png)

## What you see

- A `Tunnels` button in the tab row, with the number of open tunnels. It's 26px high with 12px text, like the buttons beside it.
- Clicking it drops down a 400px list: a box for pasting an ssh command, then a row for each tunnel, like `localhost:4181 → my-server:4181`, with `Open` and `Disconnect`.
- Under a row: `Paused`, `Nothing is running there`, or the tab it was opened in.

## How it behaves

- Cmd-clicking a `localhost`, `127.0.0.1`, `0.0.0.0` or `[::1]` link in another machine's terminal opens a tunnel to that machine, then the page. Links in this computer's terminals open as usual.
- A working tunnel to the same place is used again. A paused one is replaced. If the port is in use here, the next free one is used, and a notification says so.
- Below the paste box is what the command would open, or why it's refused.
- Tunnels run in the background and survive closing Herdr. They aren't reopened when they drop.
- It doesn't show agents' status.

## Keeping it safe

- A pasted command is never run. The machine, ssh port and `-L` forwards are read from it and checked, and a new command is built from those. Options that don't matter here are dropped, and any others are refused, such as `-o ProxyCommand`, `-R`, `-A`, `-g` and listening on other addresses.
- Every tunnel listens on `localhost` only, and uses `BatchMode=yes`, `StrictHostKeyChecking=yes` and `PermitLocalCommand=no`, with agent and X11 forwarding off.
- Only `ssh` processes with both `-N` and `-L` are listed, because others may be someone's login. Before ending one, it checks the process is still the same.

## Built from

- `tunnels.js`: reads links and commands, and lists, opens and ends tunnels. It imports nothing, so Node can test it.
- `link.js`: handles the Cmd-click, and gets the machine's ssh address from `hc machine ls`.
- `main.js`: the button and its list, drawn with gpui-base's `Popup`. It looks for tunnels every 5 seconds while the window is visible.
- The layout needs the button in the `tab-row` row.
- It runs `ssh`, `ps`, `lsof`, `dscacheutil`, `curl`, `kill`, `open` and `hc`. It connects to your own machines, and nothing else.

## Watch out

- `ssh -f` keeps its output open after it goes into the background, which would leave `exec` waiting. Send the output to a file.
- A paused process ignores `kill` until it gets `kill -CONT`.
- With nothing listening at the far end, ssh accepts a connection and closes it at once. `curl telnet://` tells that apart from a quiet server without sending anything. It only runs while the list is open.
- A server here may listen on `::1` only, and ssh would still take `127.0.0.1`. Check every listener on the port.
- One machine can have several names, so compare addresses to find a tunnel that's already open.
- Use `-S none`, or a shared ssh connection in the person's settings takes over the tunnel.

## Done when

- `npm test` passes, and `herdr-app check` passes for `tunnels`.
- Cmd-clicking a `localhost` link in another machine's terminal opens its page here, and the tunnel is in the list.
- `Disconnect` ends a tunnel, including a paused one.
- Pasting a command with `-o ProxyCommand` is refused.
