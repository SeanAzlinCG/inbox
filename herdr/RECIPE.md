# Inbox

The inbox of your coding agent, drawn in a Herdr pane beside its terminal. It lists what the agent is waiting on you for, what it found along the way and your pull requests. You answer from the pane, and the agent gets each answer as your next message.

![Inbox](preview.png)

## Before you add it

Use one of the included hosts in a local Claude Code CLI or omp session. Without a publisher, the pane says there is no inbox in the terminal.

The mod reads and writes session files through Herdr:

- It reads the session file the inbox writes under `<app home>/inbox/sessions/`.
- It writes press files, collapse files and look reports under `<app home>/inbox/presses/<session id>/`, and sets a label on the terminal that wakes the agent's host to read them.
- It runs `hc` to set that label, and the macOS `open` command on this computer for an Open button. Copy writes to this computer's clipboard.
- For an agent on another Herdr machine, it reads and writes those files on that machine through Herdr, and runs `cksum` there every 2 seconds while its pane is on screen, to read the session only when it changed. An Open of a path there says it is on that machine.
- It uses `ps` locally to detect a shared Codex daemon. The included hosts only read GitHub PRs with `gh` and do not call models.

Copy `mods/inbox/` and the repository's `LICENSE` as described in the [install instructions](../README.md#install). This build is user-managed. The reviewed host installer leaves it alone.

Type `/inbox` in Claude Code or omp to open a pane beside the terminal. PBR's desktop layout already places a separate Inbox below Dagr.

## What you see

One panel with a row of tabs at the top and a scrolling list below it.

- Status shows the current agent, whether it is working or idle, the time since its last reply, and counts for Asks, Finds and open PRs. It uses the session snapshot, not a second model.
- Asks shows each question and task the agent is waiting on, with a button for every answer.
- Finds shows what the agent noticed and left for you, such as a bug or a follow-up.
- PRs shows your pull requests with their checks and review threads. Click the repository and number or a Linear ticket ID in the title to open it in the Mac's default browser.
- Help replaces the tabs with the keys and the marks.

Tab badges count items that need attention. An open PR can appear in Status without a PRs badge.

## How it behaves

- The panel follows the last focused terminal in its tab. Session names include their Herdr space, for example `PBR-APP-12 (Widgets) - pbr: coordinator`. A shell without a host reads "No inbox in this terminal".
- A panel with `props.fleetPane` set to the coordinator's pane ID shows only that coordinator's fleet in its space. It has no scope picker. The overlay still switches fleets.
- The fleet view shows up to 420 characters of each finding's body.
- A button press writes a file for the host. The host applies it and the row shows its result. A button you press disappears until the agent has your answer, and a press nobody takes within 15 seconds reads as not applied.
- ← and → switch tabs, `j` and `k` move between rows, `z` folds a row, `u` undoes the last close, and Escape gives the keys back to the terminal.
- The mod reads the session again when its folder changes and every 10 seconds, or for an agent on another machine when its file changed, and redraws ages each minute.
- It takes its colors from Herdr's theme.

## Built from

- `mods/inbox/mod.json` leaves the pane undocked. Opening `mod.open:inbox` on the Mac shows a 720 px wide overlay at 75% of the window height. `bun build.ts` in `herdr/` generates both the manifest and `main.js` from the build settings, `herdr/src` and `core/`.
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
