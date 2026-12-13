# Inbox for Herdr

The Inbox pane shows session status, questions, findings and pull requests beside a Herdr terminal. Answering a question sends your choice to the agent as a message.

## Requirements

Use the Herdr app on macOS with a compatible Inbox host already running in Claude Code, Codex or omp. This fork supplies the pane only. Without a host publishing session data, the pane shows “No inbox in this terminal”. No build or package install is needed.

## Install

```sh
git clone https://github.com/SeanAzlinCG/inbox.git
cd inbox
mods="${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods"
mkdir -p "$mods" && mkdir "$mods/inbox" &&
  cp herdr/mods/inbox/main.js herdr/mods/inbox/mod.json LICENSE "$mods/inbox/"
```

The command stops if `mods/inbox` already exists. Use a real directory so Herdr can reload it. The reviewed host installer treats this build as user-managed.

## Open the pane

In a Herdr app terminal, type `/inbox` in Claude Code or omp. For Codex CLI, start `codex --no-daemon`. Run `herdr-app ls` and substitute the pane and terminal IDs from the same row:

```sh
herdr-app do pane.split '{"direction":"right","pane":"<pane id>","mod":"inbox","props":{"beside":"<terminal id>"}}'
```

The pane follows the last focused terminal in its tab. Use the left and right arrows to switch tabs, `j` and `k` to move between rows, and Escape to return to the terminal. The [pane recipe](herdr/RECIPE.md) covers the remaining controls and limits.

## Privacy

Keep the session and press directories under the Herdr app home private. They contain conversation details and actions the host can take on your behalf. The pane uses Herdr to read and write those files on configured remote machines. It opens web links only when asked. A separate host may send conversation data to a model, reuse answers across projects and query GitHub or GitLab when you view PRs. Review that host separately before using it with client data.

Fork of petekp/inbox at f8e9610b68c571ff6adea155da718b6888f4bf75, vetted 2026-12-13; auto-update, remote fetches and telemetry removed.
