# Working on the Herdr pane

Edit `herdr/src/` and the shared modules in `core/`. `types/index.d.ts` describes the session format. Keep session files compatible with existing publishers. The pane uses Herdr for I/O and `gpui-kit` and `gpui-base` for rendering. Keep file reads and expensive layout work outside the render loop. Herdr stops a draw after 50 ms.

Use Bun 1.4.4 in `herdr/`. Run `bun install --frozen-lockfile --ignore-scripts` for development tools, `bun build.ts` to regenerate `mods/inbox/`, then `bun build.ts --check` and `bun test tests`. Commit the generated files with source changes. Preserve the standalone banner so a host installer does not replace the pane.

`tests/mod-load.spec.ts` loads the built bundle with simulated Herdr globals. For a native check on macOS, start Herdr once to generate its type files, then run `bun run types` and `herdr-app check mods/inbox` from `herdr/`.
