# Inbox for Herdr

Use `/inbox` in a local Herdr app terminal to see questions, tasks, findings and GitHub PRs beside an omp or Claude Code CLI session. The included hosts publish what the agent explicitly records. They do not run a second model to extract questions or generate Status summaries.

## Install

Use the Herdr app for macOS with `hc` and `herdr-app` on PATH or in `~/.local/bin`. Use Claude Code CLI 2.1.333+ or a current omp with extension support. GitHub PRs need `gh` on PATH, signed in to github.com. The pane and hosts need no build or registry installs.

```sh
git clone https://github.com/SeanAzlinCG/inbox.git
cd inbox
```

If your Herdr profile already includes `mods/inbox` from `pbr-layout`, skip the pane copy. Otherwise, from the clone:

```sh
mods="${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods"
mkdir -p "$mods" && mkdir "$mods/inbox" &&
  cp herdr/mods/inbox/main.js herdr/mods/inbox/mod.json LICENSE "$mods/inbox/"
```

The command stops if the mod already exists. Use a real directory. The hosts never install or replace the pane.

Run either command from the clone in a Herdr terminal to load a host for one session:

```sh
omp -e "$PWD/omp/dist/host.js"
claude --plugin-dir "$PWD"
```

To keep using the hosts across projects, keep the clone in a permanent location. From the clone, use `omp plugin link "$PWD/omp"` for omp. For Claude Code, use `claude plugin marketplace add "$PWD"` and `claude plugin install inbox@inbox`. Avoid installing both this and the upstream Inbox plugin in the same agent. Start a new session after installing.

## Use

Type `/inbox` in the agent. It opens a pane on the right or focuses the existing one. To try it, ask the agent to use its Inbox `record` tool to ask which color to use, with Blue and Green as options. Select the question in Asks and choose an answer. You have about five seconds to undo it before the host sends it as your next message.

The agent can `close` an item by ID and use `order_prs` to order GitHub PRs. The PRs tab also picks up full `https://github.com/OWNER/REPO/pull/NUMBER` links from assistant replies. It does not discover branches or show GitLab MRs. Open, refresh, dismiss and undo are available. Merge, CI retry, comparison previews and filing issues are not.

The pane follows the last focused terminal in its tab. Use the arrow keys to switch tabs, `j` and `k` to move between rows, and Escape to return to the terminal. See the [pane recipe](herdr/RECIPE.md).

A layout can set `props.fleetPane` to the coordinator's pane ID from the Herdr layout document. That Inbox stays on the coordinator and its fleet in the same space, without a fleet menu. It waits for the coordinator to publish instead of switching to another run. Its PRs tab gathers the PRs of every session in the fleet. Each row names the session that linked it and when the PR last changed on GitHub. The global overlay still lets you choose a fleet.

If the pane says “No inbox in this terminal”, check that the host is loaded and `HC_TERMINAL_ID` is set. Set `HERDR_APP_HOME` to an absolute path for a custom profile. The default is `~/.config/herdr-app`. Noninteractive sessions, subagents, Codex, desktop clients and SSH sessions are not supported by these hosts.

**Finds** shows risks the agent records during review, including unresolved issues in the current work that it flags for you. An assigned fix stays open until verified. Questions and tasks go in Asks instead. Chat text and review files alone do not create entries or backfill earlier reviews.

## Privacy

The hosts store per-session records under `<app home>/inbox/state/`. Published snapshots and pending actions live in `inbox/sessions/` and `inbox/presses/`. Keep these folders private. Replies and handoffs go to the current agent as user messages and are subject to its normal provider and permission settings. No shared answer archive, telemetry or additional model requests.

A newly linked PR is read at once. Showing the PRs tab can refresh linked PRs every two minutes; a pinned Inbox does this for each session in its fleet while it is on screen, on any tab. Refresh and opening tracked PRs can also trigger a read. Only `gh api --hostname github.com graphql` runs, with a fixed read-only query for the linked repositories and PR numbers. No transcript is sent to GitHub. Links open on request. The pane can access files on other machines configured in Herdr, but these hosts run in local terminals only.

Fork of petekp/inbox at f8e9610b68c571ff6adea155da718b6888f4bf75, vetted 2026-12-13; auto-update, remote fetches and telemetry removed.
