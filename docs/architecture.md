# Architecture

What is in the code now. `docs/architecture-plan.md` is the plan and the reasons; each section here says what has landed and marks what is still planned.

## Contract fixtures (`tooling/contract/`)

One machine-readable file per wire format, read by both the Rust and the TypeScript side, so a drift fails a test instead of a window.

| Folder or file                             | Holds                                                         | Read by                                            |
| ------------------------------------------ | ------------------------------------------------------------- | -------------------------------------------------- |
| `relay/`                                   | relay commands and events as JSONL, and the JSON Schema       | `vscode-relay` tests, `src/testing/runtime/relay/` |
| `answer/`, `bridge/`, `names.json`         | the dev task's answer, the web bridge, names both sides share | `vscode-dev` tests, `dev-task` and `bridge` tests  |
| `manifest/<example>/declared.json`         | what the example's entrypoints declare of the manifest        | TypeScript writer test (landed)                    |
| `manifest/<example>/expected.package.json` | the example's `package.json` after the writer ran             | TypeScript writer test (landed)                    |

The manifest goldens are checked by `src/shared/manifest/example-goldens.test.ts`: it collects each example's declarations with `collectDeclarations` (`src/commands/build/declared/declarations.ts`), writes them over the example's committed `package.json` with `withDeclarations`, and compares both with the fixtures. After an intended change, `UPDATE_MANIFEST_GOLDENS=1 node --test src/shared/manifest/example-goldens.test.ts` rewrites them; review the diff. The source of each case is `examples/<example>/package.json`.

There is no Rust twin of this golden: merging declarations into a `package.json` (`withDeclarations`) is done only in TypeScript, at build time. The Rust writer, `install/manifest.rs`, starts from the manifest that merge already wrote and makes the installed one (version suffix, `main`, own contributions only), so it takes `expected.package.json` as an input and has no step that could produce it. The Rust side is covered by its own tests in `install/`.

Planned: the Rust writer (`vscode-dev/src/install/manifest.rs`) reads the same three files (source from `examples/`, `declared.json`, `expected.package.json`) and must produce the same manifest.

## State machines and plan/shell split

Landed as files, owned by the host and live areas: `src/runtime/host/changes/plan.cjs` (the pure plan of a swap), `src/runtime/host/state/` (the host's states and transitions), `src/runtime/live/lazy.cjs` (live surfaces required on first use). Their tests are under `src/testing/runtime/live/swap/` (`plan.test.ts`, `host-state.test.ts`) and `src/testing/runtime/live/api/lazy-surfaces.test.ts`.

The split they follow: a pure function takes the state and the changes and returns a plan (data, with an effect list); a thin shell runs the effects. The plan is what a test asserts on; the shell is the only part that touches the platform.

Still planned: the Rust `plan_delivery(changed, installed)`, and every transition of the generations and the swapper becoming pure.

## Plugin compiler (`src/runtime/native/plugins/`)

`compiler.cjs` is the one entry that `sidecar.cjs` and the pages' transform hook require; it keeps `createPluginCompiler`, which holds the per-run state (the recording of files, the digests seen, the containers). The pure and I/O parts live in `compile-parts/`, each with one concern and tested in `compile-parts.test.ts`:

| Module             | Concern                                                        |
| ------------------ | -------------------------------------------------------------- |
| `hash.cjs`         | SHA-256 in hex                                                 |
| `module-ids.cjs`   | forward-slashed paths, an id split into file and query         |
| `stub-names.cjs`   | the name and file of the stub that holds a module's id         |
| `file-io.cjs`      | is a path a file, a file's digest, writing a stub              |
| `import-edits.cjs` | an import's specifier rewritten by position                    |
| `container.cjs`    | opening Vite's plugin container, the config the plugins run in |

Planned: `createPluginCompiler` is still one large closure; its `transform` and `compile` steps move to pure functions over an explicit state object.

## The command line (`src/cli.ts`)

Each subcommand's modules are loaded with `import()` when it runs, so a call that only prints the usage loads none of them (`src/commands/cli.test.ts`, "loads none of the commands' modules"). `cli.ts` stays in `sideEffects` of `package.json`: importing it runs it.

## Folders

- `src/native/`: `native.ts` is the public entry (`vscode-svelte/native`); `common/` (severity, markdown), `dialogs/` (input, quick pick, notify, progress), `views/` (comment thread, status bar, tree).
- `src/webview/`: the entries `webview.ts`, `page.ts`, `inset.ts` stay; `page/` holds the page's internals (`keep.ts`, `dev-sources.ts`), `inset/` the inset placement.
- `src/shared/manifest/`: `declared.test.ts` is split into `declared-commands`, `declared-commands-fields` and `declared-views` tests, which share `nothing-declared.ts`.
