# In-flight work across hot swaps

Principle: a hot swap changes only what changed. It never interrupts any work or live state in flight, whatever its kind: transfers, streams, child processes, sockets, servers, language clients, debug, chat and terminal sessions, watchers, timers, progress, pending promises, locks, page UI state, module state and caches. Downloads are one example, not the scope.

The unit of work is the invocation root: a command handler, event listener, provider call, task or request handler, or activation. Each root that is still running when a swap lands is an operation. Long-lived resources (servers, clients, sessions) have an explicit continuity policy. `withProgress` and `runDetached` are only two ways in.

## Audit: what a swap cuts today

| Cut                                                                                           | Where                                                                                 |
| --------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Entry stops when any module it imports changes                                                | `src/runtime/host/swapper.cjs:120` (STOP_ENTRY)                                       |
| Stop effects: deactivate, subscriptions, registrations, handles, clock                        | `host/generations.cjs:~103-160`, `host/state/handlers.cjs:20-48`                      |
| Every vscode disposable disposed (commands, events, providers, output channels, status items) | `live/generation.cjs:~170`                                                            |
| Handles tagged with the scope cancelled                                                       | `live/handles/registry.cjs:~150`                                                      |
| Timers cancelled; `timers/promises` waits become `forever()` (the awaiting function hangs)    | `live/handles/timers.cjs:27-40`, `native/modules/tracked/tracked-builtins.cjs:~17-60` |
| Watchers aborted, sockets and Workers ended                                                   | `tracked/patch-watchers.cjs:89-149`, `patch-sockets.cjs`                              |
| Progress and `CancellationTokenSource` not tracked                                            | `native/dialogs/progress.ts`                                                          |
| New generation does not know the job exists (second click starts a second download)           | `live/kept/opened/command-runs.cjs`                                                   |

Survives already: old closures keep running (promises are not killed), `fetch` through the Rust relay (`relay/response.cjs:90-105` keeps it for a retired generation, `web/relay.cjs:93-110`), `child_process` (untracked), `fs.createWriteStream`, user `AbortController`s.

## Design

Registrations swap at once; work already running keeps its old closure and finishes.

| Part                                    | Home                        | Rule                                                                                                                                                                                                   |
| --------------------------------------- | --------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `Lifetime` enum (GENERATION, OPERATION) | `live/handles/registry.cjs` | the one home; handles made inside an operation are OPERATION-bound via `keep({ owner })` and the `keeping` AsyncLocalStorage                                                                           |
| Operation registry                      | `live/operations.cjs`       | `open`, `running`, `endOperation`, `settled`, `done`, `port<T>()`                                                                                                                                      |
| Implicit entry                          | `live-api.cjs`              | `window.withProgress` opens an operation, ends it on settle, runs the task inside the generation's AsyncLocalStorage; fetch with a live body reader and `child_process` spawn/exec opt in the same way |
| Explicit entry                          | `src/native/`               | `runDetached(name, async (signal) => ...)`; `signal` aborts only on user cancel, extension shutdown or max time; optional `reuse: "name"`                                                              |
| New code attaching                      | public API                  | default leaves the operation alone; may read `operations.running("download")`, await `op.done` or read the typed port                                                                                  |

## Policy per kind

Policies: SWAP (swap now), KEEP (old closure runs to completion, registrations swap at once), HAND (state handed to the new generation), HOLD (swap waits until idle, ext-dev-server style; only when KEEP is impossible).

| Kind                                                             | Today                                      | Policy                                                                          | Mechanism                                          | Observed           |
| ---------------------------------------------------------------- | ------------------------------------------ | ------------------------------------------------------------------------------- | -------------------------------------------------- | ------------------ |
| Registrations (commands, events, providers, views, context keys) | disposed at once                           | SWAP                                                                            | generation disposables                             | tests, swap log    |
| Running invocation root (handler, listener, provider call)       | closure runs, its timers/waits cut         | KEEP                                                                            | operation opened at the root via AsyncLocalStorage | `operations()`     |
| Transfer or stream (fetch body, upload, write stream)            | relay and fs survive; retry timers cut     | KEEP                                                                            | operation owns handles                             | `operations()`     |
| Child process                                                    | untracked, survives                        | KEEP                                                                            | operation owns it; ended at settle or max time     | `operations()`     |
| Socket, server, websocket consumer                               | ended with generation                      | KEEP when opened inside an operation, else HAND (re-attach through swap memory) | operation handle or swap memory                    | log line           |
| Language client, debug, chat, terminal session                   | companions and `live/kept/` keep UI        | HAND                                                                            | `live/kept/`, `webviews/handoff.cjs`, `swapMemory` | handoff log        |
| File watcher                                                     | aborted                                    | KEEP in an operation, else SWAP and re-created by new code                      | operation handle                                   | log line           |
| Timer, interval, backoff, poller                                 | cancelled; `timers/promises` hangs forever | KEEP in an operation; a root-less interval is SWAP (new code owns it)           | patched timers check ownership                     | `operations()`     |
| Progress notification                                            | untracked, spins forever if its timers die | KEEP                                                                            | opened as an operation                             | `operations()`     |
| Pending promise, lock                                            | old closure holds it                       | KEEP; new code awaits `op.done` or the port                                     | operation registry                                 | `operations()`     |
| Webview and page UI state                                        | kept by `live/kept/`                       | HAND                                                                            | kept and handoff                                   | existing tests     |
| Module state and cache                                           | lost on re-import                          | HAND                                                                            | see next section                                   | tests              |
| Anything that cannot be kept (a shared single-writer resource)   | n/a                                        | HOLD                                                                            | swap waits, bounded by `maxOperationMinutes`       | `Holding swap` log |

## Module state handover

| Facility                                             | What it does                                                                                                                                          |
| ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `swapMemory(name)` (`src/entrypoint/swap-memory.ts`) | plain data kept in `deactivate` or a disposable, taken in `activate`; one `globalThis` map shared by every version; data is validated by the new code |
| `live/kept/` and `webviews/handoff.cjs`              | keep opened views, terminals, output channels, controllers and test runs across a swap                                                                |
| Lost on re-import                                    | module-level variables, caches, singletons, class instances, closures captured by old code; an old operation still sees its own old copy              |

Plan: handover stays explicit (`swapMemory`) and becomes an operation concern too, so state an operation needs is the old module's own (it keeps its closure); state new code needs comes through swap memory or the operation port. No `import.meta.hot.data` clone: one handover facility only (SSOT).

## Lifetime classes

| Class      | Members                                                                                                                        | On swap                                                        |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------- |
| GENERATION | registrations and handles made outside an operation                                                                            | disposed at once                                               |
| OPERATION  | handles made inside an invocation root (timers, `timers/promises`, watchers, sockets, signals, output channel and status item) | kept until the operation settles, then ended by `endOperation` |

## Swap policy

| Step                       | Effect                                                                                                                                                 |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Operation starts           | `OPERATION_OPEN`                                                                                                                                       |
| Swap                       | `OPERATION_CLOSE`: registrations disposed now; `handles.release` skips entries tagged with an operation; `own()` inherits the operation from the store |
| Entry has open operations  | old `deactivate()` skipped, `DEFER_DEACTIVATE`; runs after the last one settles, late errors logged                                                    |
| Operation settles          | `OPERATION_SETTLED` (in `ENTRY_MOVES`) runs `handles.endOperation(op)`                                                                                 |
| Too long                   | `maxOperationMinutes` (default 30), then abort with a visible `Cut off` log                                                                            |
| Command removed or changed | a running call finishes on its old closure; later calls hit the new registration or "command not found"                                                |
| Web host                   | `src/runtime/web/session.cjs` shares `operations.cjs`; only fetch, timers and progress (no child processes)                                            |

## Parity with ext-dev-server

|             | ext-dev-server                                                                                                                    | vscode-svelte                                                                |
| ----------- | --------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| Mechanism   | holds the swap while a job probe is truthy (`crates/dev-hot/src/continuity/jobs.rs`, `orchestrator/held.rs`), re-checks every 2 s | keeps the old closure running and swaps registrations at once                |
| Granularity | the whole swap waits                                                                                                              | only the job's own handles and deactivate wait; new code is live immediately |
| Bound       | `max-hold-minutes` (30)                                                                                                           | `maxOperationMinutes` (30)                                                   |
| Detection   | project `busy-when` plus built-in probes                                                                                          | implicit capture plus `runDetached`                                          |

Same guarantee as a job hold (the job is not interrupted), finer grained: nothing else waits.

## Observability

| Where              | Line                                                                                 |
| ------------------ | ------------------------------------------------------------------------------------ |
| Dev server, swap   | `Swapped; 1 operation still running: "download" (started by command.download, 12 s)` |
| Dev server, settle | `Operation "download" finished; old module released`                                 |
| Dev server, bound  | `Cut off: "download" ran past maxOperationMinutes`                                   |
| Tests              | `session.operations()` on the fake host in `src/testing/runtime`                     |

## Rust side (`vscode-hot`, `tooling/crates/vscode-dev`)

Never: restart or reload the extension host, kill the host or relay, block a swap on an operation, abort an operation, edit `../intellij-svelte` (hot-core, peer-owned). May only report operations that the TS side exposes through the relay.

## Work units

| Unit                     | Owns                                                                                                          | Delivers                                                                                                                |
| ------------------------ | ------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| A registry core          | `live/handles/registry.cjs`, `live/operations.cjs` (or `live/handles/operations.cjs`), `live/disposables.cjs` | `Lifetime`, `Operation`, `endOperation`; `release` skips operation handles                                              |
| B host state machine     | `host/state/{generation-step,effects,handlers,teardown}.cjs`, `host/swapper.cjs`                              | OPERATION_OPEN/SETTLED/CLOSE, deferred deactivate, `maxOperationMinutes`, log lines                                     |
| C implicit capture       | `live-api.cjs`, `live/generation.cjs`, `native/modules/tracked/*`                                             | withProgress, child_process, fetch reader, timers inherit the operation; patched timers and `forever()` check ownership |
| D public API and web     | `src/native/`, `src/runtime/web/session.cjs`, `web/relay.cjs`, `src/shared/native/`                           | `runDetached`, `operation.port<T>()`, web wiring, types, docs                                                           |
| E Rust and observability | `tooling/crates/vscode-hot`, `vscode-dev`                                                                     | operation lines in swap output, never-reload guard test, fmt, clippy, test                                              |
| F tests                  | `src/testing/runtime/live/swap/`, `scripts/hot-matrix/cases/host/`                                            | unit tests and the hot-matrix case below                                                                                |

## Test plan

| Test                                   | Checks                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Repeating timer of a running operation | survives `release`                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `timers/promises` wait                 | resolves after a swap                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Registrations                          | disposed at once                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| Handles                                | end at settle                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `deactivate`                           | deferred until the last operation settles                                                                                                                                                                                                                                                                                                                                                                                                          |
| `maxOperationMinutes`                  | aborts, logs `Cut off`                                                                                                                                                                                                                                                                                                                                                                                                                             |
| Module no entry imports                | edit gives no STOP_ENTRY                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Web host                               | same cases                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| Hot-matrix `download-survives`         | local server streams a known-size file slowly (20 chunks, 200 ms apart, known SHA-256); a host command downloads with fetch, writes a file and shows `withProgress` with a progress timer; mid-stream edit an imported utility, then the owning module, then an unrelated one; assert identical bytes, no progress gaps, normal duration, a second run uses the new code, log shows `Swapped; 1 operation still running`, no window or host reload |

## Resource continuity policy

A long-lived resource (adapter, language client, server process, socket) is owned by its session or connection, not by the generation. Each declares one typed policy, set when it is created.

| Policy        | Meaning                                                                                                                            |
| ------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| keep          | old closure and resource run until the session or connection ends (default for sessions and clients)                               |
| transfer      | opt-in typed handover: old code hands the resource to the new generation through swap memory; new code validates it and takes over |
| close-on-swap | opt-in: ended at the swap (for resources that cannot coexist)                                                                      |

Not possible: an inline adapter's new code cannot take over a running session; it applies to the next session. Debug state in VS Code (breakpoints, stack, variables) is never touched.

## Worked examples

| Example                      | Swap lands                    | Result                                                                          |
| ---------------------------- | ----------------------------- | ------------------------------------------------------------------------------- |
| Download with progress       | edit of its module mid-stream | stream, timers and progress finish on the old closure; next click uses new code |
| Websocket or stream consumer | edit of the handler module    | old socket keeps reading to its end; new code opens its own for new work        |
| Child process                | edit of the spawner           | process runs on; output channel stays until it exits                            |
| Interval-driven poller       | edit of the poller            | opened in a root: old loop finishes; root-less: stops, new code starts it       |
| Chat or language session     | edit of its provider          | session handed over through kept/swap memory; no restart                        |

## Invariants

| Invariant              | Meaning                                                                                                                                   |
| ---------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Hot swap only          | no change reloads a window, page or host                                                                                                  |
| `loader.cjs` untouched | logic lives in `host/`, `live/`, `relay/`, `companions/`                                                                                  |
| Best practices         | Bun, SSOT (one enum home), no `any`/`as`/`!`, zod guards, files under ~400 lines, relative imports, lint never weakened, house Rust lints |

## Risks

| Risk                                             | Answer                                                                                                                                                    |
| ------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Leaks and duplicates                             | hard bound, log line, `reuse`                                                                                                                             |
| Capture too broad or narrow                      | AsyncLocalStorage does not cross VS Code callbacks into long-lived listeners (they stay disposed); raw `setTimeout` outside the store is generation-bound |
| Old and new code fight over a file, port or lock | old operation owns it until it settles; coordinate through `op.done` or the port                                                                          |
| Deactivate order                                 | old deactivate may run after new activate                                                                                                                 |
| `child_process` lifetime change                  | document, cover in tests                                                                                                                                  |
| Memory                                           | old module graph held until the operation ends                                                                                                            |
| Hung operation                                   | `maxOperationMinutes`                                                                                                                                     |
