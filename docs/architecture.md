# Architecture

What is in the code now. `docs/architecture-plan.md` is the plan and the reasons; each section here says what has landed and marks what is still planned.

## Contract fixtures (`tooling/contract/`)

One machine-readable file per wire format, read by both the Rust and the TypeScript side, so a drift fails a test instead of a window.

| Folder or file                             | Holds                                                                                         | Read by                                                     |
| ------------------------------------------ | --------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `relay/`                                   | relay commands and events (an error event carries its `reason`) as JSONL, and the JSON Schema | `vscode-relay` tests, `src/testing/runtime/relay/`          |
| `answer/`, `bridge/`, `names.json`         | the dev task's answer, the web bridge, names both sides share                                 | `vscode-dev` tests, `dev-task` and `bridge` tests           |
| `manifest/<example>/declared.json`         | what the example's entrypoints declare of the manifest                                        | TypeScript writer test; Rust `sync` hand-over (both landed) |
| `manifest/<example>/expected.package.json` | the example's `package.json` after the writer ran                                             | TypeScript writer test; Rust `sync` hand-over (both landed) |

The manifest goldens are checked by `src/shared/manifest/example-goldens.test.ts`: it collects each example's declarations with `collectDeclarations` (`src/commands/build/declared/declarations.ts`), writes them over the example's committed `package.json` with `withDeclarations`, and compares both with the fixtures. After an intended change, `UPDATE_MANIFEST_GOLDENS=1 node --test src/shared/manifest/example-goldens.test.ts` rewrites them; review the diff. The source of each case is `examples/<example>/package.json`.

The two writers do different jobs, so the Rust twin is not a second run of the same transformation. TypeScript merges declarations into the source `package.json` at build time (`withDeclarations`, `null` when nothing is declared or was written). Rust's `install/manifest.rs` (`sync`) starts from that result and makes the installed manifest: own contributions only, the loader as `main`, the installed version and identity, the activation events. The overlap is the hand-over. `install/manifest/goldens.rs` feeds each fixture's `expected.package.json` (the example's source `package.json` where it is `null`) through `sync` and asserts the result is that manifest with exactly what installing changes: every other key unchanged, `contributes` holding only the own contributions plus the Markdown flag, and, with lazy activation, an `onCommand`/`onView` event for each command and view TypeScript wrote. A change to the TypeScript output that `sync` cannot take fails the Rust test once the fixtures are regenerated; a change to `sync` fails it directly. The declared files are not read by Rust, since only TypeScript consumes declarations.

## Signal file formats (`deliver/signal.rs`, `deliver/reader.rs`, `host/signal/signals.cjs`)

`dev` asks the running loader for a reconfigure or a replace through the signal file. It writes one of two formats: the older lines (`name millis`, the options, the change) or the JSON envelope `{name, millis, options, change}`. There is no switch to flip: the reader says what it reads. While `listenForSignals` runs, `host/signal/reader-announcement.cjs` writes `<signal file>.reader` (`{format, pid, token}`, whole by write-and-rename) and withdraws it when the listener stops, only if the file is still its own. On each write, `reader::format_for` reads it and chooses the envelope only when `format >= 2` and the `pid` still runs; no file (a reader from before this), format 1, a stale pid after a crash, or a partial or corrupt file all choose the older lines. A reader that starts in place overwrites the file, so the next write already uses the envelope. An old reader never reads the file, so it is unaffected.

`tooling/contract/signal/reader.json` holds the file's suffix, the first envelope format and an example. `reader/tests.rs` (Rust, the choice as a table) and `src/testing/runtime/loading/signal/reader-announcement.test.ts` check each side against it.

## State machines and plan/shell split

Landed as files, owned by the host and live areas: `src/runtime/host/changes/plan.cjs` (the pure plan of a swap), `src/runtime/host/state/` (the host's states and transitions), `src/runtime/live/lazy/` (every live surface, the namespaces `window`, `commands` and `extensions` included, required on first touch: `parts.cjs` builds the stand-ins, `members.cjs` is the one table of the member names `live/kept/` and `live/extensions/` answer). Their tests are under `src/testing/runtime/live/swap/` (`plan.test.ts`, `host-state.test.ts`) and `src/testing/runtime/live/api/lazy-surfaces.test.ts`, `lazy-parts.test.ts` and `members-drift.test.ts`.

The split they follow: a pure function takes the state and the changes and returns a plan (data, with an effect list); a thin shell runs the effects. The plan is what a test asserts on; the shell is the only part that touches the platform.

Generations are done this way: `state/generation-step.cjs` holds `step({ state, event })` (start, activate, stop, activation failed) and `stepSwitch` (stop the previous, activate the next, bring the previous back) as pure functions returning the next state and a list of effect data (`Deactivate`, `DisposeSubscriptions`, `Log`, `RetireClock`, `Publish`, and so on). `GENERATION_MOVES` stays the one list of legal moves, and a refused move comes back as a `Refuse` effect. `state/effects.cjs` runs a list in order and keeps what each threw as a result; `state/handlers.cjs` and `state/shell.cjs` bind the effects to VS Code; `generations.cjs` only wires them. `generation-step.test.ts` holds the matrix of every event in every phase as a golden snapshot.

The swapper is done the same way: `state/swapper/step.cjs` holds `step({ state, event })` for edit, flush, planned (the `planSwap` answer), stale, start, loaded, load-failed, settled, stop, retry, reconfigure, runner-replaced and boot, and answers the next state with effect data (`Plan`, `Invalidate`, `StopEntry`, `StartAll`, `ImportEntry`, `AdoptViews`, the `Report*` lines, `ReplaceRunner`, `Log`). `ENTRY_MOVES` and `EDIT_MOVES` stay the one list of legal moves; a refused move is a `Log` effect, as the swapper always logged it and went on. `state/swapper/names.cjs` names the events and effects, `shell.cjs` applies an event to the kept state in place (so a state handed over stays the same object) and runs the effects through the same `runEffects`, and `swapper.cjs` only binds each effect to the runner, the generations and the log. `swapper-step.test.ts` holds the matrix of every event against every entry and edit status as a golden snapshot.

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

## TypeScript only, and how the runtime is compiled (`install/transpile/`, `install/runtime.rs`)

The rule: the framework is written in TypeScript with strong types, and runtime checks are zod guards (`createGuard`), never `typeof`. Only these files may be JavaScript: `src/runtime/loader.cjs` (VS Code's `main`, replaced only by a window reload), `src/launch.mjs`, `src/register-typescript.mjs`, `src/typescript-hook.mjs`, and build or generated output.

The runtime is loaded by VS Code and Node from the installed extension folder, which sits outside any package, so a `.ts` file cannot be required there. A module of `src/runtime/` may therefore be a `.ts` file, and `vscode-dev` (Rust, `oxc`) compiles it to the `.cjs` file at the same relative path in the installed copy. The loader's `require` of `host/session.cjs`, the `require.cache` swap and the changed-module names all see `.cjs`, so nothing downstream knows the source was TypeScript.

- Where: `install/runtime.rs` plans the modules (`.cjs` copied as is, `.ts` compiled; `*.d.ts` and `*.test.ts` stay behind), compiles all `.ts` in parallel (one allocator per file, no write before every file compiled), then writes only the files whose bytes differ. A `.ts` and a hand-written `.cjs` of one stem are an error; one `.cjs` that starts with `// @generated by vscode-dev from` beside its `.ts` is ignored.
- Hot swap: a save of a runtime `.ts` forces the install (`SyncGate`, `install::is_runtime_source`), which rewrites only its `.cjs`; `LoaderChange::Replaced` and `changed_modules` come from the written `.cjs` names exactly as for a `.cjs` edit; `loader.cjs` stays a byte copy and `Same` while it is unchanged. A module that does not compile writes nothing and the error names `file:line:column`.
- The contract of a runtime `.ts`: an ES module with erasable types only (`erasableSyntaxOnly`: no `enum`, `namespace` or parameter properties); relative imports name the `.ts` file (`./x.ts`, never `../`), which the output names `.cjs`; `import type` and `type` members are erased (`verbatimModuleSyntax`); a default import reads `default` of a module that says `__esModule`, else the module itself, so it imports a `.cjs` that sets `module.exports` too; `export *` skips `default`; no top-level `await` and no `import.meta` (both rejected with their position; use `__filename`); an import binds a copy of the export, not a live binding, which only a cycle can tell; `import("./x.ts")` names the `.cjs`; line numbers of a compiled file are not those of its source. `zod` and other packages of the extension are not on the installed copy's resolution path: take them with `importFromFolder({ specifier: "zod/mini", folder })` as the `.cjs` modules do, never `import "zod"` at the top of a runtime module (a `vscode` or `node:` import is fine).
- Published package: `bun run pack` runs `vscode-dev compile runtime`, which writes the marked `.cjs` beside every runtime `.ts`, checks that the tarball holds each of them, then `--clean` removes them. The release job runs the same command with the Linux build of `vscode-dev` before `npm publish`, so a consumer's `node_modules` holds plain JavaScript. The transpiler is part of `vscode-dev`, which ships in the platform packages.
- Type checking: `tsconfig.json` checks every `src/**/*.ts` strictly with the `node` and `vscode` types, runtime modules included. The `.cjs` modules not yet migrated are included through `allowJs` and are not type checked (no `checkJs`); a migrated `.ts` importing a `.cjs` takes its shape from the JavaScript. When a folder is fully migrated, nothing in it matches `src/**/*.cjs`, so it is checked as TypeScript only.

Migration status (a folder counts as migrated when it holds no `.cjs`):

| Folder of `src/runtime/`                                                                                                  | Status                                         |
| ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------- |
| `loader.cjs`                                                                                                              | exception: stays JavaScript                    |
| `host/`, `live/`, `native/`, `relay/`, `swap/`, `companions/`, `entrypoints/`, `web/`, `live-api.cjs`, `require-hook.cjs` | `.cjs`, not migrated; mechanism ready (step 0) |

## The command line (`src/cli.ts`)

Each subcommand's modules are loaded with `import()` when it runs, so a call that only prints the usage loads none of them (`src/commands/cli.test.ts`, "loads none of the commands' modules"). `cli.ts` stays in `sideEffects` of `package.json`: importing it runs it.

## Rename, handoff and proposed APIs (`install/companions/`, `src/runtime/live/webviews/handoff.cjs`)

- Pinned ids: `pinned.json` in the companions folder holds the publisher and name the companions were first named by, so a rename changes none of their ids and VS Code closes nothing they hold. `Source.identity` is the pinned one, `Source.current` the extension's own, which the docs links (`openWalkthrough`, `openSettings`) are rewritten from.
- Handoff: the old loader leaves its kept webview view types on a shared `Symbol.for` shelf; the successor binds its providers to them and resolves the open views again, so the rename no longer waits for the views to close.
- `isBuiltin`: only the carrier companion (`gated-*`, holding `chatSessions` and `languageModelChatProviders`) of an extension with `enabledApiProposals` gets the top-level `isBuiltin` key, which keeps its proposals with no flag. Trade-off: VS Code counts it as built in, so `--disable-extensions` does not disable it, and a keybinding, theme, renderer, editor or debugger it held would rank as built in; it holds none of those. Other companions never get the key, so none changes its name for it.
- Cold-start rule: the gated contributions (`GATED_CONTRIBUTIONS` in `install/manifest.rs`, `gated.cjs` in the runtime) are in the installed manifest and in the carrier. VS Code reads the manifest at a window load and enables its proposals only for an id in `argv.json`; the live add path (`extensions.json`) reads the carrier with its proposals but does not run the load-time merge that drops a user extension marked `isBuiltin` that no system extension matches (`Skipping obsolete builtin extension` in `renderer.log`). The runtime decides which of the two a window uses, from what the window did: `loadedSessions` (`chat-sessions.cjs`) notes, before the first adopt, whether the description loaded gated contributions with `enabledApiProposals` still set (VS Code clears them for an id it does not enable them for). If so (`isLoadedEnabled`), `apply.cjs` hands the reconciler the plan without carriers (`isBuiltin` in each plan companion), so the carrier is taken off the list and never added: a window with the flag registers at load and nothing twice. If not, `reconcile.cjs` `restoreDropped` compares the list with `vscode.extensions.getExtension` at every apply; a built-in companion the list names but VS Code does not run is taken off the list and put back after a second, which VS Code adds live with its proposals, in a second or two, in the same extension host. Deciding from the window's own load means a flag added to `argv.json` while a window runs changes nothing until it restarts, and no rule is written twice (Rust never reads `argv.json` to decide).
- Probe fallback: `companions/proposals-probe.cjs` looks for the carrier in `vscode.extensions.all` and compares its proposals with the source's; `chat-sessions.cjs` shows a status bar stand-in per added type until it passes.
- argv fallback: `install/argv.rs` edits `argv.json` text in place (comments and trailing commas stay) to list the installed id, only with `--enable-proposed-api` on `dev` or `install`; it prints a restart notice once.

## Companions and what they close (`install/companions/split.rs`, `src/runtime/companions/extensions/reconcile.cjs`)

The rule: an edit never removes or replaces a registration the user has open, unless the edit is of that registration's own identity.

- Parts: a view container is a part (`viewcontainer-<id>`) that holds the container alone, so its id changes only with the container's id, title, icon or place. Each view is a part of its own (`view-<id>`, in a contributed container or VS Code's own). `viewsWelcome`, commands and menus are parts as before. Nothing in a part's hash comes from another part: the extension's display name and `enabledApiProposals` are not in it (only the carrier, `gated-*`, holds the proposals, which also ends the `CANNOT USE these API proposals` log lines).
- Order: the plan names, per companion, the views, the containers it defines and the containers its views join (`views`, `containers`, `viewContainers`). The reconciler reads the same of a companion it removes off `getExtension(id).packageJSON`. A companion whose view or container ids no removed companion holds is added before the removal (`stepsAhead`); one whose ids are held waits, since VS Code refuses a second registration of an id in the same step.
- Keepalive: VS Code closes a container with no view and lands on Explorer, so the plan has a `keepalives` companion per container (`keepalive-<id>`, one view named `Updating`), added before the swap of the container's last view and removed after; it is never among `extensions`, so a crash leaves it only until the next reconcile removes it as unwanted.
- Container swap: a changed container is the one swap that must recreate it (VS Code has no API to change a container's title or icon in place; none was found). VS Code leaves the views of a dropped container behind, so the reconciler removes and adds the container's views again with it. The window is on Explorer for a fraction of a second and then on the new container; the activity-bar item, the pane and the window itself (renderer, extension host) are the same.
- Transition: a companion of the older naming (`container-<id>-<hash>`, container and views in one) holds ids the new ones need, so it is removed first (`legacy` in the plan), and the log says once that the panel may close once.

## Folders

- `src/native/`: `native.ts` is the public entry (`vscode-svelte/native`); `common/` (severity, markdown), `dialogs/` (input, quick pick, notify, progress), `views/` (comment thread, status bar, tree).
- `src/webview/`: the entries `webview.ts`, `page.ts`, `inset.ts` stay; `page/` holds the page's internals (`keep.ts`, `dev-sources.ts`), `inset/` the inset placement.
- `src/shared/manifest/`: `declared.test.ts` is split into `declared-commands`, `declared-commands-fields` and `declared-views` tests, which share `nothing-declared.ts`.

## The API surface (`src/shared/api`, `src/webview/api`, `src/web/parity`, `src/chrome`, `src/components/api`)

- Tables: `src/shared/api/` is generated by `vscode-dev gen api` from `@types/vscode` and the proposed API snapshot, driven by `decisions.json`. Each member has one decision (web, chrome or vscode as is); precedence is web over chrome over vscode. `bun run gen:api:check` gates drift.
- Page client (`src/webview/api`): `page/` is the page's side (`createApi`, `createPort`, scopes, handles); `host/` is the host's (`createApiBridge`: allowance, dispatch, marshalling, handle store). It rides the scoped window bridge (`src/webview/window`): that bridge answers the members that have a list of their own (commands, settings, files, clipboard, `fetch`), the generic api everything else, and `createPort` routes between them so a caller never learns which.
- Denylist (`denylist.ts`): `authentication`, `tasks`, `debug`, members with `terminal` or `secret` in the name and `register*` are refused for every page, because a page is a document that loads content and must get no token, process, secret or code of its own; the page's types read the same lists. Files, documents and proposed members need naming one by one in `allow.api.members`.
- Parity: `src/web/parity` installs web APIs on a page over a `ParityPort`; `connectParity` gives it the page client's port. `src/chrome` is `chrome.*` for a host module and a page; it speaks its own message keys beside the web bridge's and shares `src/web/page/requests.ts` with it. `src/components/api` holds rune stores over an `ApiPort`, which `connectApiPort` makes from the page client.
- Hot swap: there is one tracking mechanism. `import "vscode"` in a host module answers `createLiveApi`'s forward proxies (`src/runtime/live-api.cjs`, `live/generation.cjs`), which record every disposable any call returns, by entrypoint, and dispose them when the next generation takes over, so a raw `onDid*` or `register*` call is not duplicated by an edit (`src/testing/runtime/live/api/raw-vscode-hot.test.ts`). The web host builds the same live API (`src/runtime/web/session.cjs`). `loader.cjs` is untouched. Page-side, scopes end with their component and a swapped host rejects a call it cannot answer, as the window bridge does.
- Proposed APIs: a proposed member is typed and reachable only when named in `allow.api.members`; `vscode-dev check manifest` warns of an `enabledApiProposals` entry the tables do not know.
- npm: `exports` lists `./vscode`, `./components/api`, `./web/parity`, `./chrome` and `./chrome/page`; `bun run pack` fails when any `exports` target is missing from the tarball. `@types/chrome` is an optional peer dependency.

## Plans

- `docs/vscode-api-surface-plan.md`: the plan to expose the full `vscode` API (generated, tracked) and web-API parity to host modules and pages; units A to F have landed (see the sections below).
- `docs/in-flight-operations-plan.md`: the plan to keep a running operation (a download, a progress task) alive across hot swaps; units A to F.
