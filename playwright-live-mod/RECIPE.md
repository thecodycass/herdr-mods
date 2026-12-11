# Playwright Live mod: recipe

Live pictures of the Playwright browsers agents use, in Herdr's side panel, with its own button next to Files and Changes. Install the mod as `~/.config/herdr-app/mods/playwright-live/`.

## What it looks like

- The tab-row button matches Files and Changes: 26px high, the monitor icon and `Playwright Live`, `selected` while the panel shows it. When agents have a browser open, a 16px round badge in `working` with the number in `background` follows the label: one per agent (terminal), or per browser when its terminal isn't known. Its tooltip says how many agents are using a browser.
- The panel is a card like the Scratch Pad's: a 54px header with `Playwright Live` and how many agents' browsers there are, then a scrolling list.
- Each browser is a card: a dot (`working` while the picture is under 3 seconds old, otherwise `idle`), the agent's terminal name, its machine (`This computer` or the machine's name), `live` or how old the picture is, the tab count when over one, the page's address, then the picture, as wide as the panel and keeping its shape (at most 420px tall).
- Clicking a card shows only that one, as large as the panel allows; clicking it again or `Show all` shows them all. When the panel is maximized every picture is shown large.
- With no browsers, it says so and why one might be missing. A machine that can't be reached shows its error in `blocked` under the header.

## How it works

- `watch/watcher.js` runs on each machine, piped into `node --input-type=module - --watch`, so nothing is installed there. Every second (every 2 seconds with `--count`) it lists processes with `ps -ww -eo pid=,ppid=,args=`, keeps Chrome main processes (the program's name has `chrom` or `headless_shell`, and no `--type=`) that have `--remote-debugging-port` and a `--user-data-dir`, reads the port Chrome picked from `DevToolsActivePort` in that folder, asks `/json/list` for its tabs, and takes a JPEG of the first page with `Page.captureScreenshot` over a WebSocket it keeps open per tab. It prints one JSON line per browser list, and one per picture only when the picture changed. With `--count` it only lists the browsers and their terminals, without connecting to them. The agent's terminal is the `HC_TERMINAL_ID` of the browser or its nearest parent (`/proc/<pid>/environ` on Linux, `ps eww` on macOS).
- `watch/relay.js` runs here while Herdr is open, as a background `hc` terminal labelled `playwright-live.relay`. It starts the watcher on each machine: over `ssh -o BatchMode=yes <machine> "bash -lc 'exec node …'"`, or with its own node for this computer. It writes each picture to `<herdr home>/data/playwright-live/frames/<machine>-<pid>-<n>.jpg` (a new name each time, so the panel draws the new one; old ones are removed after 3 seconds) and `state.json` with every machine's browsers and the pictures' sizes read from the JPEG header. A watcher that stops is restarted after 5 seconds, and its last error line is shown.
- The button (`main.js`) writes `wanted.json` (`{ at, machines, pictures }`: the machines with terminals, and whether the panel is open) every 3 seconds, starts the relay if no terminal has the `playwright-live.relay` label, and reads `state.json` every 2 seconds for its count; the panel reads it every second while open (and writes `wanted.json` too, in case there's no button). When `pictures` changes, the relay starts each watcher again with or without `--count`, ignoring the old one's output, and removes its pictures when it goes to counting. The relay ends 20 seconds after `wanted.json` stops being written, and removes its pictures.
- `browsers.js` turns the state and Herdr's terminals into cards, and has no Herdr imports, so Node can test it.
- Pictures are sized from `on_size_change` divided by Herdr's zoom, and placed absolutely in a box of that size; otherwise `image()` draws them at their own size.
- `panel.js` is the Scratch Pad's: opening the panel on `playwright-live`, and double-clicking the header to maximize it, sharing `shared("panel.maximized")` with the Scratch Pad and Files+.

## Playwright

Playwright starts Chrome with `--remote-debugging-pipe`, which nothing else can use. The mod needs Playwright MCP started with `--config` pointing to `{"browser":{"launchOptions":{"args":["--remote-debugging-port=0"]}}}`: Chrome then also opens a port on 127.0.0.1 and writes it to `DevToolsActivePort`. Playwright and the agent are not affected. The mod only calls `/json/list` and `Page.captureScreenshot`.

## Checks

- `npm test` covers finding browsers in `ps` output, the terminal lookup, the relay's handling of pictures and lines split across reads, switching between counting and pictures, the agent count, JPEG sizes, fitting pictures, and the cards.
- In Herdr: with the panel open and an agent using Playwright, its picture shows within a few seconds and follows the page.
