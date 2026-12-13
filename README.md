# Inbox

I have ADHD. Working with an agent in a chat thread format is very cognitively taxing. The number of things you're having to hold in your head begins to compound the longer the session goes on. The questions, bugs, ideas, and tasks all begin to pile up and intermix making it difficult to keep everything in line.

Inbox provides immediately apparent relief here by giving your agent an organized, stable place to surface everything that needs a decision. Inbox also makes sure your agent always provides a proactive, anticipatory set of quick actions on each item, including a recommended action.

Even better, Inbox provides your agent a place to surface latent issues and opportunities, ones that it might otherwise gloss over in the interest of exclusively addressing the task at hand.

Inbox is available for Claude Code in the terminal and desktop app, Codex in the ChatGPT desktop app, and omp in the terminal. In the Herdr app, it can also open in a pane beside the terminal. Each variant is uniquely crafted for each platform, but works in same fundamental way in all of them.

## Install

This fork ships only the Herdr pane. Install it alongside an existing, compatible Inbox host in Claude Code, Codex or omp. Without a host, there is no session data.

```sh
git clone https://github.com/SeanAzlinCG/inbox.git
cd inbox
mods="${HERDR_APP_HOME:-$HOME/.config/herdr-app}/mods"
mkdir -p "$mods" && mkdir "$mods/inbox" &&
  cp herdr/mods/inbox/main.js herdr/mods/inbox/mod.json LICENSE "$mods/inbox/"
```

The command stops if the destination already exists. Use a real directory, not a symlink.

## Using it

Type `/inbox` in Claude Code or omp, or open the Inbox tab in the ChatGPT app. The
inbox has four tabs: Status, Asks, Finds and PRs.

The inbox starts empty. Give your agent a task, and the first rows come after
its reply: a question it asked you, with its answers as buttons, and the Status
of the work. In Claude Code, the line above the prompt reads "Nothing needed"
until then.

To see every part with sample items, run `/inbox demo` in Claude Code or omp.
Presses on them change only the samples. In Claude Code, press Hide demo or run
the command again to go back. `/inbox demo recording` leaves out the notices
that mark the samples, for a video. In omp, they last until the panel closes.

### Status

Where the session's work stands, for someone coming back to it cold. The page
names what the session is focused on now, then each part of the work with
where it stands. A part idle for a day says how long. Subagents and other work
running under a part show beneath it. A part that waits on a question or task
of yours says so, and View opens it. A line marks where you last looked, so
what changed since then sits above it. Finished work folds into a count you can
open.

You can set a goal with a finish line, such as "2.5 in the store". The page
then groups the work under the goal's milestones, and the inbox keeps the goal
and its milestones current. You can edit or remove the goal at any time. One
you typed stays until it is met. One the inbox inferred moves on when the work
does.

The page is a guide to the work, not a log. The second model call after each
reply writes it. When that call fails, the page says so.

### Asks

Questions the agent asked you, and tasks only you can do.

The agent doesn't have to do anything special to put a question here. After
each reply, a model reads what the agent wrote and records each question in
it, with its possible answers. The agent's recommended answer comes first.
Press an answer and it goes to the agent as your message, a few seconds later,
so Undo can take back a wrong press. You can also type
your own reply, or press Explain to have the agent say more before you decide.

When a question is a design choice, such as two layouts or two ways to build a
feature, Compare has the agent try each answer against your code and make a
page that shows them side by side, which opens from the question. The page
leads with the agent's pick, and the agent's reply gives the pick, its reason
and the page's path. Where the agent can run a subagent in the background, the
comparison runs there, so you can keep working. The question reads
"Comparing…" until the agent reports back. After 30 minutes with no report, it
reads "No comparison came back", and you can press Compare again.

A task is something like signing in or adding an API key. It comes with
buttons for its steps, such as copying a command or opening a file. In Claude
Code, running the command with `!` closes the task once it succeeds. Dismiss
drops a task you won't do, without a message to the agent.

### Finds

Bugs, risks and ideas the agent noticed outside the task it's working on. The
agent records them and carries on with its task, and you decide later which
ones to act on. Fix on an issue, or Do it on an idea, hands it to the agent.
File issue has the agent file it in your issue tracker, such as Linear or
GitHub, or link the issue that already covers it. Reply sends your own words
about it. Explain has the agent say why it matters and what fixing it would
involve, without acting. Discuss talks it through, and Dismiss drops it.

### PRs

Pull requests from this session and your current branch. Each one is marked
Blocked, Ready or Waiting, and lists what blocks it: review comments waiting
on you, failing checks and merge conflicts. Buttons hand the work to the
agent: address one review comment or all of them, draft a reply, fix a
failing check, resolve conflicts, or merge. Fix and Resolve conflicts show only
while GitHub still shows the problem. A PR that merges or closes leaves the tab
on its own, with Undo to keep it there. Clear merged and closed, at the top of
the tab, clears any that stay, except your current branch's own.

Your agent can also put the PRs in an order, such as which to merge first. The
tab then lists them first, numbered, under what the order is for and why. When
a ranked PR changes, the tab says so and offers Rank again.

### It keeps itself up to date

When you answer a question in your own message, a task gets done, or the
agent fixes a finding, the inbox closes the item. Closed items fold away under
the open ones, each with how it ended. One you dismissed keeps Reopen there for
the rest of the session.

The agent reads the inbox too. Beside each of your prompts, it sees what's
still open and what you answered, even after the conversation is compacted.

Every press shows what it did right away. Discuss reads "Discussing…" until
the agent replies, then "✓ Discussed".

### In each app

Help lists the keys and what each mark means.

- **Terminal:** each action shows the letter that runs it. The number keys
  switch tabs, and `j` and `k` move up and down. On the Status, they move
  between the rows that have a button, and the letter beside a button presses
  it. ctrl+x tab moves focus from the prompt to the line above it, then to the
  panel, then back to the prompt.
- **Claude desktop app:** you click. Type `/inbox` to open the pane. Clicks in
  the pane are checked on the Claude Code engine 2.1.309 and later.
- **ChatGPT app:** you click, or press the same keys as in the terminal. The
  tab shows no letters.
- **Herdr app:** see [Herdr app pane](#herdr-app-pane).
- **omp:** `/inbox` opens the panel over the conversation, and esc closes it.
  Each action shows the letter that runs it, and Reply is `t`. Arrow keys move
  between rows and between a row's buttons, and enter presses the focused
  button. Tab, or the number keys, switch tabs. On the Status, `j` and `k`
  move between the rows that have a button, and the up and down arrows scroll
  the page.

In Claude Code, a line above your prompt counts what needs you and the
findings waiting, with a button that opens the panel. When Claude stops on an
error, a second line says why, with a Resume button after an API error. The
ChatGPT app has no such line. omp has a line with the same counts. It says
`/inbox` opens the panel, and it has no stop line.

### Herdr app pane

In a Herdr app terminal, the inbox can open in a pane beside the terminal.

Type `/inbox` in a supported host, or see [the pane recipe](herdr/RECIPE.md) for the manual split command.

## Cost

In Claude Code, the inbox adds two things:

| What the inbox adds | Tokens | Cost at API prices |
|---|---|---|
| A Sonnet call after each of Claude's replies, to update the inbox | 3–4k in, about 2k of it cached. 100–250 out. | About 0.5¢ per reply, or 1¢ after 5 idle minutes |
| A second Sonnet call, to write the Status tab | About 1.2k in and 14–44 out on a short exchange (three eval runs: 1,175–1,214 in). A catch-up over a conversation reads more: 1,358 in and 100 out in the one run. | Less than the first call, which reads about 3k in |
| Its instructions and tools, sent with every request Claude makes | About 1,350, cached | Under 0.1¢ per request |

On a Claude plan, these count toward your usage limits.

In Codex, the update after each reply runs through the `codex` binary inside
the desktop app, with your Codex sign-in. It makes two calls per reply. Each
carries about 12,000 input tokens of base instructions, which every
`codex exec` call includes, plus its own prompt. The earlier single call came
to about 16,000. It counts toward your plan's usage.

## What it runs, sends and changes

This covers the Claude Code mod. [codex/README.md](codex/README.md) covers
the Codex plugin. The omp extension runs the same `gh` and `glab` queries. Its
update request goes through omp's own connection to the provider of the model
it uses, and holds the same things as the Claude Code request.

**What leaves your machine.** Five things, and nothing else:

- After each of Claude's replies, the inbox sends two Sonnet requests to
  Anthropic through Claude Code's own model connection. Both hold your last
  prompt, Claude's reply, the inbox's open items, and a line for each tool
  Claude ran. A tool line reads like `ran: npm test` or
  `edited src/app.ts`. [Cost](#cost) gives the request's size.
- When the inbox may have missed a turn, it asks the same model, with the same two calls, to update it
  from the whole conversation. It forks the conversation for this, or reads
  the transcript after a resume.
- To fill the PRs tab, it runs read-only `gh` queries: `gh pr view`,
  `gh api graphql` for review threads, and `gh api rate_limit` for when a rate
  limit resets. They reach GitHub under your own `gh` sign-in. The inbox never
  reads your GitHub token.
- For GitLab merge requests, it runs read-only queries: `glab api graphql` to
  read them, and `glab api` to find your branch's. They reach your GitLab host
  under your own `glab` sign-in. Only the host names in glab's config file reach
  the inbox, never its tokens.
- When you press Re-run on a failed check, it re-runs that workflow run's failed
  jobs with `gh run rerun --failed`, or on GitLab retries the pipeline with
  `glab api -X POST projects/<project>/pipelines/<id>/retry`.

**Programs it starts.**

| Program | When |
|---|---|
| `git` | To read the current branch and the remotes (`git branch --show-current`, `git remote -v`), which say whose PRs the PRs tab shows |
| `gh` | To fill the PRs tab, and to re-run a failed check's workflow run when you press Re-run |
| `glab` | To fill the PRs tab with GitLab merge requests, and to retry a pipeline when you press Re-run |
| `sh -c` | In a repository with no GitHub remote and a remote on a host other than gitlab.com, to list the GitLab hosts in glab's config file |
| `ssh -G` | For such a remote on an SSH alias glab does not know, to find the host the alias points to. It connects to nothing. |
| `open` | When you press a button that opens a link, file or folder |
| `test -x` | Before opening a file. An executable file is shown in Finder, not run. |
| `herdr pane report-metadata` | Only inside a Herdr pane, to show what waits on you and each tab's count in Herdr's sidebar |

**Messages it sends as you.** When you press an answer or action button, the
inbox sends Claude a message in your name. The message is the answer you
chose, or a request about the item, such as asking Claude to fix a finding.
Resume, on a stopped turn, sends `Continue`. Every message it sends starts
from a press. When you mark a task Done that Claude is waiting on, the inbox
tells Claude a few seconds later, or once Claude's running turn ends.

**What it adds to Claude's context.**

- Its instructions, about 1,350 tokens, in every request.
- A note beside your prompt when you answer one of Claude's numbered
  questions, or when the inbox changed since Claude last saw it.
- Its open items after the conversation is compacted, so Claude keeps them.

**What its hooks see.**

- Tool calls. The inbox reads each call to write the tool lines above, to
  show a question while Claude's question dialog is open, and to find a PR
  this session opens with `gh pr create`. It passes every call on unchanged,
  except calls to its own two tools. `record` saves a question, a task or a
  finding and `close` closes an item. The inbox answers these itself, so they run
  without a permission prompt.
- Permission prompts. While Claude Code asks you to approve a tool call, the
  inbox shows a row for it, then passes the request on unchanged. It never
  approves or denies a permission prompt.
- Tool descriptions. It lists its own two tools to Claude up front, instead
  of behind tool search. It leaves other tools' descriptions alone.
- Shell commands you run with `!`, and their output. A command that runs
  with nothing on stderr closes a task that asked you to run it.
- Session starts. After `/clear`, a resume or a fork, the inbox loads that
  conversation's items. It passes the event on unchanged.
- Your theme setting, to match its colors.

**What it keeps.** The inbox saves each session's items, and the PRs it
tracks, in Claude Code's plugin storage on this machine. It keeps the 40
most recent sessions and deletes older ones. An item can summarize part of
the conversation, so it may name the people in it. Nothing goes to the
plugin's author.

It also adds the `/inbox` command.

## Developing

[docs/developing.md](docs/developing.md) says how to run and build the inbox from a clone.
