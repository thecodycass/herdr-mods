# Meetings: design

Status: draft for review. Only the one-on-one voice call is built so far.

## What it is

Agent Call becomes a **meeting room**. You pick a **Meeting Template** from a dropdown at the top. The template sets:

- who is in the room,
- the agenda,
- how the agents take turns,
- which Markdown files get written when the meeting ends.

A meeting is a typed chat or a voice call: voice is a toggle, not a different feature.

### Decisions

- **One meeting at a time.**
- **Grok is the only voice.** Grok hosts and runs the meeting. Claude and Codex only type in the chat, and Grok mentions their posts when it matters ("Claude posted a concern in the chat").
- **Participants run on what you already have.** Claude and Codex use your CLI logins (`claude -p`, `codex exec`), read-only. Grok uses your xAI key.
- **20 minutes at most.** A warning at 18 minutes, then the write-up starts at 20 and the meeting ends.
- **Cost is tracked after every meeting,** call or text, per agent and in total, so templates and agendas can be tuned.
- **Files:**
  - Each meeting's files go to `~/Documents/Meetings/<date> <time> <template>/`.
  - Its items also go to your Scratch Pad as one note per meeting.
  - Every file is Markdown in a fixed format for its meeting type (below).
- **Git access for the orchestrator:** it can see all git activity on GitHub and on both machines, read-only.
- **The Standup report** runs Monday to Friday at 6:00 Eastern. It lists tasks and action items for each repo invited to the standup.

## The window

```
┌───────────────────────────────────────────────────────────────────────────┐
│ Meeting Templates [1:1 ▾]   ● Voice on   12:04 / 20:00   Grok $0.21  CLI 3│ ← top bar
├──────────────────────────────────────────────┬────────────────────────────┤
│ You       Should the board scroll per column?│ AGENDA                     │
│ Grok 🔊   Per column. One long list hides …  │ ☑ Goal                     │
│           👍 Claude  🤯 Codex                 │ ☐ Options                  │
│ Claude    Agree, and pin "Needs you" …       │ ☐ Decide                   │
│ Codex  ✋  Question: what about 50 agents?   │ ☐ Action items             │
│                                              ├────────────────────────────┤
│                                              │ ACTION ITEMS               │
│                                              │ - [ ] Pin Needs you column │
│                                              │   owner: board · due: today│
├──────────────────────────────────────────────┴────────────────────────────┤
│ [Type to the room…                                        ] [Send] 🎙 ⏺ 👥 │ ← chat, mic, record, participants
└───────────────────────────────────────────────────────────────────────────┘
```

- **Transcript** in the middle: who said what, with reactions. 🔊 marks what Grok said aloud.
- **Agenda:** the template's checklist. Grok ticks items off and moves on, so the meeting doesn't wander.
- **Action items:** what the meeting has to do afterward. You and the agents add to it during the meeting.
- **Top bar:**
  - the template dropdown,
  - the voice toggle,
  - the clock against the 20-minute cap,
  - spend so far: dollars for Grok, CLI turns for Claude and Codex.
- **Bottom bar:**
  - **Chat:** type to the room.
  - **Mic:** voice on or off.
  - **Record:** saves the transcript.
  - **Participants:** invite or remove agents.

  Mute and Leave stay.

## Participants and turns

- **Grok** is the host and orchestrator. It speaks when voice is on and writes in the chat when it's off. It decides who answers next, asks for opinions ("Claude, challenge this"), keeps to the agenda and the clock, and writes the closing files.
- **Claude and Codex** answer in the chat when Grok gives them a turn. They read the transcript and, when it helps, the sessions and repos involved.
- **Nobody edits files or runs commands.** Participants only read. Anything that leaves the meeting needs your Y (below).

### No endless loops

These are rules in the meeting program's code, not instructions to the models:

1. **Only Grok gives turns.** Claude and Codex reply only when named for that turn. They never trigger each other.
2. **At most 4 agent replies per message of yours,** then the room waits for you. Each template can set its own number.
3. **Caps per meeting:** 20 minutes, 60 replies, and a cost cap of $2 by default. At a cap, the meeting wraps up.
4. **Reactions are free.** A reaction never asks anyone to reply. ✋ only queues a turn, for Grok to give or not.
5. **Repeats are dropped.** A reply that says the same thing as one of the last few gets cut.

## What the orchestrator can see

All read-only:

| Where | How |
|---|---|
| GitHub | `gh`: commits, pull requests, issues, reviews and checks for the meeting's repos |
| This Mac | `git log`, `git status` and branches in the meeting's repos |
| pc2 | the same, through `hc exec --on pc2` |
| Agents | `hc read` on their sessions; the Board's finder for their sub-agents |

The "meeting's repos" are the ones in the template or invited in Participants. For a 1:1 about one agent, that's the agent's own repo.

## Repos

Meetings, the Standup and later features read one local file, `~/.config/herdr-app/repos.json`. Nothing about your repos is in the code.

- **Each repo has:**
  - a name,
  - its GitHub repo, if it has one,
  - every place it lives: this Mac, pc2, or both,
  - when it was added, and whether by you or automatically.
- **Adding by hand:** a **Repos** panel in the meeting window lets you type a path and pick the machine. It finds the repo's root and GitHub remote and saves it. You can also edit the file in the Markdown editor.
- **Added automatically:** whenever an agent starts in Herdr in a folder that isn't listed yet, its repo is added. Herdr finds the git root on that agent's machine and its `origin` remote. If the remote is on GitHub, the `owner/name` is saved too. A repo already listed for another machine gets the new place added to it. Folders that aren't git repos are skipped.

  The always-on Agent Views mod in your top bar does this, so it works in every layout.
- **Started with:** tide-tables (pc2, no GitHub remote), herdr-mods, beach-map, and weather-notes (on this Mac and on pc2).

## Templates

The templates are yours to edit, so they live in your Documents, not inside the mod: `~/Documents/Meetings/Templates/<name>/`.

- **First run:** the first time Meetings runs, it copies its starting templates there. It never overwrites a template you've changed. A mod update brings new templates, not changed ones.
- **Editing:** the **Meeting Templates** dropdown has **Edit templates…** at the bottom. It opens the templates folder in the Files+ Markdown editor, so you can change the formats and agendas there.
- **Checks:** a broken `template.json` is reported in the window, and that template is skipped. The meeting never starts on a half-read template.

Each template folder holds:

- `template.json`: participants, agenda, turn and cost caps, voice on or off, and which repos from `repos.json` it covers, by name.
- `summary.md`, `action-items.md` and the like: the fixed Markdown formats for that type's files. The model fills them in; it doesn't invent its own layout.

Copy a folder to make your own type.

### 1:1

You and Grok, about one agent or a topic. Voice on by default.

- **Agenda:**
  1. Goal
  2. Options
  3. Decide
  4. Action items
- **Writes:** `summary.md` and `action-items.md`.

`summary.md`:

```markdown
# 1:1 · <agent or topic> · <date>

**Repo:** <repo> · **Agent:** <program> (<machine> / <terminal>) · **Length:** <mm:ss>

## Discussed
- …

## Decided
- …

## Open questions
- …

## Action items
See action-items.md (<n> items)
```

### Standup

The morning report, then a 1:1 with Grok about it. Details below. Voice on by default.

- **Agenda:**
  1. Highlights
  2. Blockers
  3. Customer issues
  4. Repeated problems and safeguards
  5. Plan for the day
- **Writes:** `summary.md` and `action-items.md`. The standup's `report.md` is already in the folder.

### Action items (format shared by every type)

Every meeting writes `action-items.md` in this format, and the same items go to the Scratch Pad note:

```markdown
# Action items · <meeting type> · <date>

## <repo>
- [ ] <what to do> — owner: <agent or you> · due: <today | date> · from: <who raised it>
  - why: <one line>
- [ ] …

## Follow-ups for you
- [ ] …
```

An item for an agent can be sent to that agent's terminal as a note, after your Y.

### Brainstorm and BugBash

Later, in the same shape. Brainstorm adds Claude and Codex as typing participants. BugBash adds screen sharing after the browser work.

## The Standup report

- **When:** Monday to Friday at 6:00 Eastern. It runs as a scheduled job on your Mac, `~/Library/LaunchAgents/dev.herdr.standup.plist`, with one entry per weekday.
- **If the Mac is asleep at 6:00:** the report runs when it wakes. To have it ready on time, you can run `sudo pmset repeat wake MTWRFSU 05:55:00` once. It needs your password, so I won't run it.
- **What it covers:** the repos named in the Standup template (`template.json` → `repos`), looked up in `repos.json`. By default that's all of them. For each repo it reads:
  - git on both machines and GitHub, since the last report,
  - the sessions of agents working in that repo, read only, which never interrupts them.
- **Who writes it:** `claude -p`, read-only, on your Claude login, into the format below.
- **When it's done:** a Herdr notification says the report is ready. Clicking it opens the Standup meeting.

`report.md`:

```markdown
# Standup report · <weekday, date>

## <repo>
**Since last report:** <n> commits · <n> PRs opened, <n> merged · <n> issues opened, <n> closed

### Tasks in progress
- <task> — <agent> on <machine> · <status: working | blocked | waiting on you>

### Action items
- [ ] <what to do> — owner: <agent or you> · why: <one line>

### Blockers
- …

### Customer issues
- …

### Repeated problems
- <pattern> — seen in <where> · suggested safeguard: <one line>

## Today
- [ ] <the day's list across all repos>
```

## After every meeting

Each meeting writes these to `~/Documents/Meetings/<date> <time> <template>/`:

```
transcript.md      everything said, with times and reactions
summary.md         in the template's format
action-items.md    in the shared format
cost.md            this meeting's cost, below
meeting.json       template, participants, caps, for tuning
```

Two more places get updated:

- **Scratch Pad:** a note named `Meeting · <date> <template>`. It holds the action items and a link to the meeting folder.
- **The cost log:** `~/Documents/Meetings/costs.csv`, one row per participant per meeting. You can compare templates over time with it.

`cost.md`:

```markdown
# Cost · <template> · <date> · <mm:ss>

| Participant | Turns | Tokens in / out | Audio min | Cost |
|---|---|---|---|---|
| Grok (voice) | 14 | 41k / 6k | 7.5 | $0.41 |
| Claude (CLI) | 5 | 88k / 3k | — | $0.31 at API rates · $0 on your plan |
| Codex (CLI) | 4 | 62k / 2k | — | ~$0.20 at API rates · $0 on your plan |
| **Total** | 23 | | | **$0.41 billed · $0.92 at API rates** |

Agenda: 4 of 4 done · Action items: 6 · Ended by: you | 20-minute cap | cost cap
```

- **Grok:** cost comes from the usage xAI reports with each reply, at the prices set in `config.json`.
- **Claude:** cost comes from `claude -p --output-format json`, which reports it.
- **Codex:** cost is estimated from the tokens it reports.

Claude and Codex show two numbers: what it would cost at API prices, and $0 billed on your plan.

## Anything that leaves the meeting needs your Y

The same as the hand-off today: nothing is sent, filed or opened until you press **Y** on the exact text. That covers:

- notes and action items sent to agents,
- GitHub issues and pull requests,
- reports sent anywhere.

The files written to the meeting folder and the Scratch Pad note don't need a Y.

## Reactions

Agents react when it fits; they don't react to every message, and you can react too.

| | Meaning |
|---|---|
| 👍 | agree or acknowledge |
| 👎 | disagree |
| ✋ | has a question: queues a turn for Grok to give |
| 🤯 | learned something new |
| 💥 | an incredible idea |
| 😊 | thanks for the compliment |
| 👀 | will look into it: adds an action item |
| 🖕 | being made fun of |
| 🤣 | a joke landed |

## How it's built

- **The meeting program** is a Node program, grown from `voice/agent-call.js`. It runs in a Herdr terminal on your Mac and owns:
  - the voice,
  - the turns and caps,
  - the participants,
  - the clock,
  - the cost log,
  - the files.
- **The window** is the Call mod. It draws the meeting from files in the meeting folder. Your messages, reactions and button presses go back through a small inbox file. Herdr mods can't hold network connections, so the voice and model calls live in the meeting program.
- **Tests** cover the rules: turn order, the 4-reply and 60-reply caps, the 20-minute and cost caps, the Y gate, the file formats and the cost sums. They run against fake providers, so they cost nothing.

## Build order

1. **Chat and Record:** type to Grok without a call, save the transcript, and write `cost.md` and the cost log. Also the 20-minute cap, and adding repos automatically to `repos.json`.
2. **The meeting window:** transcript, agenda, action items, reactions and the template dropdown. Adds the 1:1 template and its files, plus the Scratch Pad note.
3. **Standup:** the weekday 6:00 report and its notification, the git and GitHub reading, and the Standup template.
4. **Participants:** Claude and Codex typing in the chat, with the turn rules, and the Brainstorm template.
5. **BugBash:** after the pc2-to-Mac browser link.

## Settled

- **Standup repos:** all repos in `repos.json` by default. The Standup template can name fewer.
- **Grok's prices** for the cost log come from xAI's pricing page, set in `config.json` so you can change them.
