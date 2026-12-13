# Inbox

The inbox of your coding agent, drawn in a Herdr pane beside its terminal. It lists what the agent is waiting on you for, what it found along the way and your pull requests. You answer from the pane, and the agent gets each answer as your next message.

![Inbox](preview.png)

## Before you add it

The pane needs a separate Inbox host in Claude Code, Codex or omp to publish the session. This fork does not include those plugins. Without a publisher, the pane says there is no inbox in the terminal.

The mod reads and writes session files through Herdr:

- It reads the session file the inbox writes under `<app home>/inbox/sessions/`.
- It writes press files, collapse files and look reports under `<app home>/inbox/presses/<session id>/`, and sets a label on the terminal that wakes the agent's host to read them.
- It runs `hc` to set that label, and the macOS `open` command on this computer for an Open button. Copy writes to this computer's clipboard.
- For an agent on another Herdr machine, it reads and writes those files on that machine through Herdr, and runs `cksum` there every 2 seconds while its pane is on screen, to read the session only when it changed. An Open of a path there says it is on that machine.
- It uses `ps` locally to detect a shared Codex daemon. The host handles model requests and pull request refreshes.

Copy `mods/inbox/` and the repository's `LICENSE` as described in the [install instructions](../README.md#install). This build is user-managed. The reviewed host installer leaves it alone.

The mod has no place in any layout. Type `/inbox` in Claude Code or omp to open it beside the terminal. Anywhere else, split a pane for it:

```
herdr-app do pane.split '{"direction":"right","pane":"<pane id>","mod":"inbox","props":{"beside":"<terminal id>"}}'
```

Take the pane and terminal ids from the terminal's row in `herdr-app ls`. The `beside` prop keeps the panel in that terminal's tab. The Codex CLI has no `/inbox`, so use this command there.

## What you see

One panel with a row of tabs at the top and a scrolling list below it.

- Status shows the goal, its milestones and what is open, running and finished.
- Asks shows each question and task the agent is waiting on, with a button for every answer.
- Finds shows what the agent noticed and left for you, such as a bug or a follow-up.
- PRs shows your pull requests with their checks and review threads, and a Refresh button.
- Help replaces the tabs with the keys and the marks.

Asks, Finds and PRs show a count.

## How it behaves

- The panel shows the inbox of the terminal you last focused in its tab, and keeps it while the panel itself has focus. A shell terminal reads "No inbox in this terminal", and an ended session reads as ended. A Codex CLI on the daemon every Codex CLI shares reads "No inbox in this terminal" too, and says to start Codex with `codex --no-daemon`, the only way it reports to its own terminal for now.
- A button press writes a file for the host. The host applies it and the row shows its result. A button you press disappears until the agent has your answer, and a press nobody takes within 15 seconds reads as not applied.
- ← and → switch tabs, `j` and `k` move between rows, `z` folds a row, `u` undoes the last close, and Escape gives the keys back to the terminal.
- The mod reads the session again when its folder changes and every 10 seconds, or for an agent on another machine when its file changed, and redraws ages each minute.
- It takes its colors from Herdr's theme.

## Built from

- One mod, `mods/inbox/`, with `mod.json` (`{ "place": "none" }`) and `main.js`. Bun builds `main.js` from `herdr/src` and the inbox's shared code in `core/`, so do not edit it. `bun build.ts` in `herdr/` rebuilds it.
- The mod uses `herdr` for focus, panes, terminal labels, folder watching, file reads and writes, `exec` and `hc`, and `gpui-kit` and `gpui-base` for drawing.
- It has no art and no layout.

## Watch out

- Herdr kills a draw that takes 50 ms. The mod builds its list once per read and reuses it, so each draw stays short.
- Herdr does not reload a mod whose folder is a link. Copy the files in as a real folder.
- A host outside a Herdr terminal publishes nothing for the panel, and neither does a host whose terminal also has `HERDR_PANE_ID` set.

## Done when

- `herdr-app check mods/inbox` passes.
- With the inbox running in a Herdr terminal, `/inbox` opens this panel to the right of the terminal.
- Answering a question in the panel gives the agent your answer as a message, and the row shows its result.
- Focusing a second terminal switches the panel to that terminal's inbox.
- The panel draws in Herdr's light and dark themes.
