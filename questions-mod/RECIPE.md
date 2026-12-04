# Questions

A side panel with the questions your agents have asked that you haven't answered, in a tab for each agent. You can reply from the panel.

![Questions](preview.png)

## What you see

- A `Questions` button in the tab row, with the number of open questions. It's 26px high with 12px text, like the buttons beside it.
- A tab for each agent with open questions, showing its name and how many. Tabs wrap onto more rows, so none are out of sight. With no questions, the panel just says `No open questions`.
- Under the tabs, a line like `my-app · Working 4m · opus-5-5 · 84k context` and a `Go to agent` button.
- Below that, the selected agent's questions, the message each was in, and a reply box.

## How it behaves

- Replying to an agent straight after a question clears it. Once the agent has said or done something else, the question stays until it's answered in the panel or `Got it` is clicked. This matters because a background task finishing can start an agent working again before you've seen its question.
- An agent's tab goes away once its questions are answered, and the next one is selected. It stays while there's unsent text in its reply box, so the reply can't go to another agent.
- A question asked again replaces the earlier one.
- A reply starts with `You asked: "…"`, because the agent may have moved on. Enter sends, and Shift-Enter adds a line.
- An agent waiting on a menu or permission shows what it's waiting for. It has to be answered in its terminal, so the reply box is replaced by a note saying so.
- Helpers that agents started with `hc run` get their own tabs. Claude Code's built-in subagents don't, because they report to their main agent.

## Built from

- `reader.js`: finds open questions in saved Claude Code and Codex conversations. It runs in Node on the agents' machine, and Node can test it.
- `main.js`: draws the button when its props are `{ "part": "button" }`, and the panel when it has none. The button reads the conversations every 5 seconds while the window is visible, and shares what it finds with the panel.
- `panel.js`: opening and closing the panel.
- The layout needs the button in the `tab-row` row, and a block with the id `agent-questions` at the end of the `panel-body` stack.
- It runs `hc`, `node` and `lsof`. It reads `~/.claude` and Codex's open conversation files, and keeps the questions in Herdr's shared values. Nothing leaves your machines.

## Watch out

- `hc get` gives an agent's process. Claude Code's conversation is named in `~/.claude/sessions/<process>.json`, and Codex keeps its file open, so `lsof` finds it.
- Claude Code marks what a person typed with `origin.kind` `human`. Other user entries are tool results and notifications.
- Codex doesn't report a status, so it isn't in `agents()`. Use `terminals()`.
- Claude Code doesn't save a menu's question until it's answered. Take it from the terminal's `report`.
- Enter in a `Textarea` adds a new line and also sends `submit`, with or without Shift.
- These are the agents' own files, and an update to Claude Code or Codex could change them.

## Done when

- `npm test` passes, and `herdr-app check` passes for `agent-questions`.
- An agent that asks a question gets a tab, and the number on the button goes up.
- A reply sent from the panel reaches the agent, and its tab goes away.
- An agent waiting on a menu shows the menu's question.
