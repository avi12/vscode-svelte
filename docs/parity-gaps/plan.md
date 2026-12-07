# Parity gaps: plan

Temporary; deleted when the work lands. Rows per gap (what the author writes, implementation, how an edit applies
live): `gaps.md`. Manifest keys (G22): `manifest.md`.

## Waves

A wave starts only when the previous one passed every gate.

| wave | items                                                                                                                           |
| ---- | ------------------------------------------------------------------------------------------------------------------------------- |
| 0    | upgrades (done); group bloated folders, split bloated files, literals to enums                                                  |
| 1    | G2+G8 exports and markdown-it; G3+G4 webview; G7+G21 dev sync and handshake; G13+G14 test and targets; G16+G20 fetch and timers |
| 2    | G1 ESM; G9+G11 dev ids and activation; G17+G18 swap limits; G22 live manifest and its three bugs                                |
| 3    | G5+G6 page plugins and imports (may answer no); G19 custom documents                                                            |
| 4    | live check in a sandbox VS Code (G10, G12, every feature and its swap); G15 documented; API.md; merge `--no-ff`                 |

## Limits

The window's own copy of a running extension's manifest, `extensionKind`, adding `browser`, the proposed-API launch
flag, the `loader.cjs` bootstrap and the web worker host's lack of Node and ESM.

## Rules for every agent

- Token efficient: grep and line ranges, never re-read an edited file, filter long output, batch calls, one scripted pass
  for mechanical moves, affected tests while iterating, no narration, report only the requested facts
- Before writing a helper script, grep `~/.claude/scratch-library/INDEX.md`; reuse, extend, then create
- Shared checkout: edit only your own files, and your own lines in aggregator files, with targeted edits
- No git; no repository-wide formatting, builds or doc generation
- A compile error in a file you do not own is someone else's unfinished work
- Never launch an editor, never kill a process you did not start
- Never edit `../intellij-svelte` (another session works there); report what you would need from `hot-core`/`web-hot`
- Clean up your build output and test profiles when done; never source
- Bun only; follow `CLAUDE.md`; never weaken a lint rule or test, no disable comments
- Every feature must hot swap; test each swap path. Report: files, tests and results, each hot-swap path and its test,
  what is unverified
