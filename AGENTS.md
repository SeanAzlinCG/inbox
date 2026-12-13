# Working on Inbox for Herdr

`hosts/session.ts` owns one local session. `hooks/register.ts` adapts Claude Code CLI events and `omp/src/host.ts` adapts omp. `core/` holds the ledger, press handling and shared view logic. `types/index.d.ts` describes the session format. Keep the hosts compatible with the pane's format-1 files. Enforce action restrictions in the host even when the UI hides a button.

Keep the hosts local to interactive Herdr terminals. Do not add a second model call, transcript scanning, a shared answer archive or automatic pane replacement. Keep GitHub reads in `core/runtime/host-prs.ts` and use fixed argv, never a shell. The pane uses Herdr for I/O and `gpui-kit` and `gpui-base` for rendering. Keep I/O and expensive layout work outside the draw loop. Herdr stops a draw after 50 ms.

Use Bun 1.4.4. From the repository root:

```sh
bun install --cwd herdr --frozen-lockfile --ignore-scripts
bun omp/build.ts
bun herdr/build.ts
bun omp/build.ts --check
bun herdr/build.ts --check
bun test hosts/tests
bun test herdr/tests
```

Commit regenerated `omp/dist/host.js` and `herdr/mods/inbox/` with source changes. Preserve the standalone pane banner. Claude loads the TypeScript module named in `hooks/hooks.json` directly.

The tests simulate the agent APIs and Herdr globals. For a native check on macOS, start Herdr once to generate its type files, then run `bun run types` and `herdr-app check mods/inbox` from `herdr/`.
