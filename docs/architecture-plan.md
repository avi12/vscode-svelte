# Architecture plan: contract, state, seams, watching

Goal: easier to maintain and faster, with every change still applied by hot swap (no window reload, no extension host restart).
Research: arch-research (sources below). Audit: current instances by file. `hot-core`/`web-hot` (shared with intellij-svelte, main 371ef449) are never edited here; nothing below breaks them.

## Principles taken from comparable tools

| Principle | Source | Applied as |
|---|---|---|
| One machine-readable contract feeds every language | LSP `metaModel.json` generators: https://go.googlesource.com/tools/+show/master/gopls/internal/protocol/generate/README.md ; schemars JSON Schema is also a runtime validator: https://cetra3.github.io/blog/sharing-types-with-the-frontend ; ts-rs "export in tests": https://github.com/manifest/ts-rs | Rust serde types are the source, a committed schema is derived, TS checks against it, a test fails on drift |
| Invalidate by content, stop at the nearest accepting boundary | Turbopack: https://nextjs.org/blog/turbopack-incremental-computation ; Vite HMR: https://vite.dev/guide/api-hmr | Hash before copy/parse/announce; classify a change as swap, host restart or pending-reload by one pure function |
| Settle window, rename = delete+add, rescan on overflow | Watchman: https://facebook.github.io/watchman/docs/cmd/subscribe.html ; ReadDirectoryChangesW overflow: https://learn.microsoft.com/nl-nl/windows/win32/api/winbase/nf-winbase-readdirectorychangesw ; chokidar atomic: https://github.com/paulmillr/chokidar | One shared debouncer; dedupe paths; Node polling coalesced |
| Narrow activation, lazy imports | https://code.visualstudio.com/api/references/activation-events | Lazy `require` of live surfaces and companions; per-command `import()` in the CLI |
| Results at seams, throw only at the platform edge | neverthrow: https://www.npmjs.com/package/neverthrow ; thiserror/anyhow split: https://google.github.io/comprehensive-rust/error-handling/thiserror-and-anyhow.html | `{ ok, value } / { ok: false, error }` unions in the host and live code |
| One state at a time, explicit transitions | XState: https://stately.ai/docs/machines ; typestate: https://docs.rust-embedded.org/book/static-guarantees/typestate-programming.html | Typed state maps replace Sets and booleans; Rust enums replace flags |
| Two-phase apply, rollback, escalate | Flutter: https://docs.flutter.dev/tools/hot-reload ; webpack HMR status machine: https://webpack.js.org/api/hot-module-replacement | Already validated and rolled back (66f95ec); the plan makes the phases explicit types |
| Pure core, thin shell | https://kyle.au/notes/technology/development/functional-core-imperative-shell-pattern ; sans-IO: https://docs.rs/crate/sansio/1.0.1/source/README.md | `planSwap`, `plan_delivery`: pure; shells do IO |
| Borrow, own only at the boundary | https://serde.rs/lifetimes.html | `Arc<str>`, `Cow`, `&Path`; no churn in small control messages |
| Golden tests | insta: https://docs.rs/crate/insta/1.47.2/source/src/lib.rs | Fixtures shared by Rust and TS; table tests for swap decisions |

Research gaps (not cited): `bytes::Bytes`/memmap, extension host crash recovery. Not planned for that reason.

## Hot-swap rule for every item

`src/runtime/loader.cjs` is the one file only a reload replaces, so no item changes it or any path it requires. Wire formats change in two steps: readers accept old and new first, writers switch after. The Rust servers already hand over on upgrade, so a format change never meets a reader that cannot parse it.

## Plan

| ID | Item | What changes | How an edit still hot swaps | Test |
|---|---|---|---|---|
| P1 | Relay contract | `schemars` (pinned) derives `tooling/contract/relay.schema.json` from `vscode-relay/src/protocol*.rs`; TS `relay/protocol.cjs` and `web/protocol.cjs` read one generated module; drift fails | `relay/` is a swapping module; the wire is unchanged, only its definition moves | Rust: regenerate and compare to the committed file; shared `tooling/contract/relay/*.json` fixtures round-trip in Rust and decode in TS |
| P2 | Signal file | JSON envelope `{name, millis, options, change}` where change is the enum `swap` or `restart(reason)`; `host/signals.cjs` accepts the legacy line format and JSON, then Rust writes JSON | Reader (`host/signals.cjs`) swaps first; old and new files both parse, so a running window never sees an unreadable file | Fixtures for both formats in TS; Rust writer test against the same files |
| P3 | Task answer and web bridge | Fixtures shared by Rust (`answer.rs`, `web.rs`) and TS (`dev-task.ts`, `bridge.ts`); names both sides need live in one generated list (`names.json`) with a test comparing Rust consts and TS consts | Dev tooling only; no running window involved | Both sides parse each fixture; the names test fails on drift |
| P4 | Watching and batching | One debouncer in `vscode-sources` used by `vscode-dev` and `vscode-hot/settings.rs`; path de-dup in `folders.rs`; rescan by content hash on overflow; Node polling in `follow.cjs`/`typescript-proxy.cjs`/`signals.cjs` goes through one coalescing helper that skips by stat then hash; webview `watch.ts` batches events per 50 ms | Rust servers hand over; Node helpers sit in swapping modules | Recorded event-sequence replay (rename pairs, duplicates, overflow); helper tests with a fake clock |
| P5 | Hash before work | Skip copy/announce when bytes are unchanged (`deliver/assets.rs`, `side.rs`); skip cargo `rebuild` when crate inputs are unchanged (`successor.rs`); `guard/graph.cjs` caches parses by content hash | A skipped no-op is invisible; a real edit changes the hash and applies as today | Unit tests: unchanged input is not copied/announced/rebuilt; changed input is |
| P6 | Results at seams | `generations.cjs`, `swapper.cjs`, `session.cjs`, `guard/**`, `live/custom-documents.cjs`, `live/editors/stand-ins.cjs`, `relay/*` return `{ ok, value }` / `{ ok: false, error }` with a typed reason; throws only at the VS Code adapter | Pure refactor inside swapping modules; rollback behaviour stays and now carries the reason in the log and the status line | A failing start/stop/activation returns its reason; existing rollback tests still pass |
| P7 | State machines | Host: `Map<name, running | failed | stale | loading>` replaces `failedNames/failedIds/editedIds`; generations `Starting -> Running -> Stopping -> Retired`; live handles `Live -> Disposing -> Disposed`; Rust `Pending` enum for undelivered files; `is_restart_needed` becomes the P2 enum | In-process state; the machine is rebuilt from the running generation when a new module takes over, so no restart | Transition tables: every legal move passes, every illegal one is refused |
| P8 | Pure core, thin shell | `host/plan.cjs`: `planSwap(state, changes) -> Plan` (swap, restart host, pending reload); `generations` transitions pure with an effect list; Rust `plan_delivery(changed, installed) -> Delivery`; `compiler.cjs` (497 lines) split into hash, stub names, compile, cache io | Same decisions, executed by the same shell; the plan is also what the status line reports | Table-driven decisions (edit kind -> plan); golden snapshots of plans for an edit matrix |
| P9 | Lazy loading | `live-api.cjs` requires each `live/*` surface on first use; companions required only when declared (inside `companions/apply.cjs`, not the loader); `cli.ts` imports each command with `import()` | Lazy `require` inside swapping modules; a surface touched later loads the current version | Test that nothing loads before first use (fake `require` log); CLI start time not regressed |
| P10 | Borrowing in Rust | `Arc<str>` scope and `Arc<Failure>` in `vscode-relay`; `Cow<[u8]>` in signing; borrowed paths in `deliver/side.rs`; entry API in `contents.rs`; `contributes` moved not cloned in `companions/source.rs`; probe by `&Path` in `tsconfig.rs` | Rust servers hand over | Existing tests plus a clone-free assertion where cheap; `cargo clippy` clean |
| P11 | Golden tests | `insta` (pinned) snapshots for the relay messages, signal envelope, `package.json` per example from both TS and Rust manifest writers, and plans from P8 | Test-only | Snapshots reviewed once, then diffs fail the gate |
| P12 | File and folder hygiene | Split `compiler.cjs`, `loader.test.ts`, `declared.test.ts`; group folders over ~10 files (`src/webview`, `src/native`, `src/runtime/host`, `src/runtime/live`, `src/testing/runtime/live/surfaces`); never move a path the loader requires directly (keep a facade there); the repo root keeps its config files (tool-required) | Moved modules keep one stable entry per path the loader requires, so a swap finds them | Gate fails a new or grown file over ~400 lines or folder over ~10 files; existing tests still pass |

## Execution

Branch `feat/architecture-hardening`, this plan committed first. Dev server paused while agents edit (it hot swaps repo edits into Avi's window). One shared checkout, no worktrees, no git in feature agents.

| Agent | Owns | Items |
|---|---|---|
| A1 | `tooling/crates/vscode-relay/**`, `src/runtime/relay/**`, `src/runtime/web/protocol.cjs`, `tooling/contract/relay/**` | P1, P10 (relay), P11 (relay) |
| A2 | `vscode-dev/src/session/deliver/**`, `vscode-dev/src/tasks/**`, `src/runtime/host/signals.cjs`, `src/shared/protocol.ts`, `src/commands/tasks/**`, `src/commands/web-dev/**` | P2, P3, P5 (deliver), P8 (`plan_delivery`), P10 (deliver) |
| A3 | `src/runtime/host/{swapper,generations,session,plan}.cjs`, `host/guard/**`, `src/runtime/swap/**` | P5 (graph), P6, P7, P8 (host) |
| A4 | `src/runtime/live/**`, `src/runtime/live-api.cjs` | P6 (live), P7 (live), P9 |
| A5 | `vscode-dev/src/watching/**`, `vscode-dev/src/install/**`, `vscode-sources/**`, `vscode-hot/src/settings.rs`, `src/runtime/companions/**`, `src/runtime/host/changes/**`, `src/webview/window/host/watch.ts` | P4, P10 (install, sources), P9 (companions) |
| A6 | `src/runtime/native/plugins/**`, test files over the limit, `src/cli.ts`, folder grouping outside the owners above, `src/shared/manifest/**` goldens | P12, P9 (cli), P11 (manifest) |

Aggregator files (`package.json`, `Cargo.toml`, `.fallowrc.json`, `.oxlintrc.json`) take targeted one-line edits only. One gate agent then runs every gate (check, test, lint, fallow, pack, fmt, clippy, cargo test, the 12 examples), checks the size limits, commits digestibly with the trailer, and merges to main with `--no-ff`. No push.
