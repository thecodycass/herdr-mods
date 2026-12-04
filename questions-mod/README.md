# Questions mod

Agents often ask something and then carry on working, so the question scrolls away. Click **Questions**, at the top of the window, to see what they're still waiting to hear from you. The number on the button is how many questions are open.

<img src="demo.gif" width="420" alt="Clicking the Questions button, reading an agent's question in its tab, and replying from the panel">

- Each agent with open questions has a tab. Under the tabs are its status, model and context size, and a **Go to agent** button.
- Reply in the box at the bottom. Enter sends, and Shift-Enter adds a line.
- With several questions, click the one you're answering. The agent is told which question your reply is for.
- A question is cleared when you reply straight after it. If the agent has already carried on, it stays until you answer it in the panel or click **Got it**.
- Works with Claude Code and Codex, on your Mac and on machines connected to Herdr. Other agents only show up when they're waiting on a menu or a permission.
- Only sentences that end in a question mark count, so "let me know which you prefer" is missed.

## Install

You need Herdr Desktop on a Mac, and [Node](https://nodejs.org) on each machine your agents run on.

1. If you don't have this repo yet, get it:

   ```sh
   git clone https://github.com/thecodycass/herdr-mods.git ~/herdr-mods
   ```

2. Copy the mod into Herdr:

   ```sh
   cd ~/herdr-mods
   rsync -a --delete questions-mod/mods/agent-questions/ ~/.config/herdr-app/mods/agent-questions/
   herdr-app check ~/.config/herdr-app/mods/agent-questions
   ```

3. Run `herdr-app status` to see which layout you use. If it's Herdr's own `main`, make a copy you can change. Herdr switches to it:

   ```sh
   herdr-app do layout.clone '{"name":"main","as":"my-main"}'
   ```

4. In your layout's file in `~/.config/herdr-app/layouts/`, add the questions to the end of the `panel-body` block's `children`:

   ```json
   { "id": "agent-questions", "type": "block", "content": { "mod": "agent-questions" } }
   ```

5. Add the button. If your layout has a `tab-row`, put this at the end of its `children`:

   ```json
   { "id": "agent-questions-button", "type": "block", "size": { "px": 130 }, "content": { "mod": "agent-questions", "props": { "part": "button" } }, "window_drag": true }
   ```

   If it doesn't, replace the `tabs` block with this row. Give the row the `size` your `tabs` block had, and keep that block's own `content`:

   ```json
   {
     "id": "tab-row", "type": "row", "size": { "px": 46 }, "resizable": false,
     "children": [
       { "id": "tabs", "type": "block", "size": { "weight": 1 }, "content": { "mod": "sheet-tabs" }, "window_drag": true },
       { "id": "agent-questions-button", "type": "block", "size": { "px": 130 }, "content": { "mod": "agent-questions", "props": { "part": "button" } }, "window_drag": true }
     ]
   }
   ```

To update the mod, run `git pull`, then the `rsync` line again.

## Change it

Run `npm test` to test a change. [RECIPE.md](RECIPE.md) explains how the mod works.
