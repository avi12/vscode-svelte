# vscode-svelte

- Bun only: `bun.lock` is the lockfile; the examples are Bun workspaces (`examples/*`)
- Gates after each change: `bun run check` (tsc), `bun run test` (`node --test`), `bun run lint` (`avi12-lint`: oxfmt,
  oxlint, ESLint for Svelte templates, stylelint; the shared setup is `avi12/lint-config` v0.15.1, so fix the code,
  never the rules), `bun run fallow` dead-code audit; `bun run lint:fix` applies the fixers. `bun run lint:size` fails
  a file over 500 lines of non-test code, or one that grows past `scripts/file-size-baseline.json` (`--update` tightens
  it). `bun run lint:rust` is `cargo fmt --check` and clippy on `tooling/`; `bun run lint:all` runs lint (which covers
  Rust), the size check and fallow in parallel
- `tooling/crates/vscode-dev`: the dev loop. What of it needs JavaScript is `src/commands/tasks/dev-task.ts`, a Node
  process that ends with its answer; names both sides need are defined in `src/` and sent in that answer
- `vscode-dev gen api [--check]` (crate `tooling/crates/vscode-api`) writes the VS Code API tables and types under
  `src/shared/api/` from `@types/vscode`, the vendored `scripts/api/proposed/` snapshot and `decisions.json`; `bun run
  gen:api` writes, `bun run check` fails on drift; edit the Rust model or `decisions.json`, never a `*.generated.ts`
- The installer and the manifest and i18n checks are Rust, in `vscode-dev` (`install`, `check manifest|i18n`); `src/`
  only calls them. `tooling/crates/vscode-sources` is the one scan of the folders outside an extension, for both servers
- `tooling/`: the Rust server `vscode-hot`, which takes `hot-core` by path from `../intellij-svelte/tooling`, never a
  copy; an exact pin both manifests share must match the sibling's, which `bun run check:pins` (part of `check`) verifies. After a change there: `cargo fmt --check`, `cargo clippy --all-targets -- -D warnings`; after a change of the
  core, `cargo test` in its workspace too
- Publishing: `src/launch.ts` (the bin, compiled to `.mjs` in the tarball) registers a hook that strips `.ts` types,
  since Node refuses to under `node_modules`. `vscode-svelte/vite` alone is loaded without it (by `svelte-check` and the
  editor), so it imports only `svelte-syntax.ts`, and `release bin-modules` ships both compiled; `bun run pack` proves the tarball; there is ONE npm package: the Rust binaries are release assets
  `vscode-svelte-<target>-<version>.tgz` (`src/shared/native/platforms.json` is the one list of targets) that
  `scripts/install-binaries.mjs` (plain Node; no install script: the runtime runs it lazily through
  `src/shared/native/package-binaries.ts`, and `vscode-svelte fetch` does) downloads, checks against `binaries.json` and unpacks to `bin/<target>/`;
  the release workflow stages them (`vscode-dev release stage-binaries`). The same archives carry the optional Node addons of `platforms.json`'s `addons`
  (`video-addon.node`, built from `tooling/crates/video-addon`); only an extension that imports `vscode-svelte/video` needs it,
  and no ffmpeg is bundled. The `rust` CI job decodes a real MP4 through it on all three systems
- `scripts/mirror/rows.ts` is the one table of what this repository takes from `../intellij-svelte` (CSS drawings, CSS and HTML data,
  doc links, the symbol locator and `SymbolKind`): `bun run gen:mirror` writes the `*.generated.ts` copies, `bun run gen:mirror:check`
  (part of `check`) fails when one differs or the sibling is missing; a fix goes upstream, never into a copy, and a new thing to share
  is a row
- `src/es/` holds the polyfills and `catalog.ts`, which says what a finished bundle needs; `src/commands/build/polyfills/` adds
  that to what `build` writes. The runtime of `dev` has no bundler, so `bun run gen:es` writes them as text to
  `src/runtime/native/polyfills/scripts.generated.ts` (`gen:es:check`, part of `check`, fails on drift): run it after a change there
- `src/shared/engines/` answers which Chromium, Node and V8 the oldest VS Code of `engines.vscode` has: read an engine there, never
  write one down (`bun run gen:engines` updates the table). `bun run support` (crate `vscode-support`) writes
  `docs/guide/language-support-table.md` from it, `web-features` and `scripts/support/map/`: a feature the oldest VS Code lacks needs
  a row in `rows.json`, with the test that proves it, else `cargo test` and `bun run check` fail
- `src/runtime/` is TypeScript that `vscode-dev install` compiles to CommonJS (its contract is at the top of
  `tooling/crates/vscode-dev/src/install/transpile.rs`); it imports through `#runtime/*`
- `src/runtime/loader.ts` is a bootstrap that only a window reload replaces, so keep logic out of it and in the modules
  that swap (`host/`, `relay/`, `companions/`, `swap/kernel.ts`). `swap/store-data.ts` and `web/shims/async-hooks.ts`
  hold what the entrypoints keep, so a change of one restarts them (`host/changes/units.ts`); keep both minimal
- What the runtime reads from outside its types is checked by a zod guard (`shared/zod/`). `companions/typescript-proxy.ts`
  (in tsserver), `web/shims/async-hooks.ts` and what a built extension bundles (`entrypoints/lifecycle.ts`) have no zod
- `src/runtime/web/`: what `dev --web` runs in the web worker extension host; no Node builtins there
- The examples: `bun run check` and `bun run build` in each folder under `examples/`
- `src/` runs in Node without a bundler, so its imports name the file (`./x.ts`, or the `imports` of `package.json`
  such as `#shared/x.ts`); a `../` import is banned
- The host modules run on `vscode-hot` and build on this package's own Vite, with tsconfig `paths` resolved by both;
  pages run on `vscode-web` and build on the extension's Vite. An example maps `@/*` to its own root in `tsconfig.json`, and its pages config sets
  `resolve.tsconfigPaths`

Exemptions live in config with a reason, never as a disable comment:

- `.oxlintrc.json`:
  - `id-length` takes `winui-svelte`'s exceptions, which add `z`: zod is imported as `z` everywhere
  - The runtime modules it lists may `require`: they load a module only when they use it, or anew after an edit
  - `src/cli.ts`, `src/launch.ts`, `src/register-typescript.ts`, `src/commands/tasks/dev-task.ts`,
    `src/commands/pages/runes/compiler-hook.ts`, `src/es/es.ts` and `src/testing/runtime/module-globals.ts` turn
    `house/tree-shaking` off: importing one runs it
  - `src/es/shared/reflect.ts` turns `no-restricted-globals` off: a polyfill calls what it is given through `Reflect`, since
    other extensions share the host's `Function.prototype`; every module of `src/es/` takes it from there
  - `src/es/types/*.d.ts` turn `id-length`, `no-restricted-exports` and `typescript/no-explicit-any` off: they add to
    TypeScript's own interfaces, whose type parameters (`K`, `V`) and `any` a second declaration must repeat, and a text
    file is its default export
  - `src/runtime/native/modules/evaluator/versions/construct-as.ts` turns `house/house-syntax` and `no-restricted-globals`
    off: only `Reflect.construct` makes an instance for a `new.target` that is another function's
  - `src/testing/runtime/fake-vscode.ts` turns `house/positional-parameters` off: its fake `commands` namespace mirrors VS
    Code's positional `registerCommand(id, callback)` and `executeCommand(id, ...args)`
  - `src/typescript-hook.ts` turns `house/positional-parameters` off: Node's `load(url, context, next)` hook signature
  - `src/webview/window/{messages,progress,quick-pick}.ts` turn `house/positional-parameters` off: they mirror VS Code's
    `window` functions
  - `examples/*/entrypoints/` turn `no-restricted-exports` off: an entrypoint is its default export
  - `src/i18n/messages.ts` turns `house/positional-parameters` off: `getMessage(name, substitutions)` mirrors
    `chrome.i18n.getMessage`'s positional signature
  - `src/runtime/web/shims/node-{events,path}.ts` turn `house/positional-parameters`, `naming/convention` and
    `no-restricted-exports` off: they mirror Node's `EventEmitter` and POSIX `path` (positional signatures, a static
    `EventEmitter`, a default export), which an extension's `import "events"` / `"path"` expects
  - `src/video/video.ts` turns `house/positional-parameters` off: `videoPreview(file, options)` mirrors intellij-svelte's
    helpers of the same names, so plugin code ports unchanged
- `.oxlintrc.json`, `.oxfmtrc.json` ignore `src/shared/api/**/*.generated.ts` (written by `gen api`) and
  `scripts/api/proposed/` (VS Code's own files, vendored); `.fallowrc.json` ignores the latter and lists the generated
  types' exports as used
- `.fallowrc.json`, `.oxlintrc.json` and `.oxfmtrc.json` re-include `src/commands/build/`: it is source, which the shared
  `**/build/**` ignore would hide
- `.stylelintrc.json` lets `custom-property-pattern` accept `--vscode-*`: VS Code names its theme variables in
  camelCase
- `.fallowrc.json` names the entries the framework loads by convention (`vscode-svelte.config.ts`,
  `pages/*/main.ts`, the runtime), ignores `postcss-html` (stylelint loads it for Svelte) and `vscode-svelte` (the
  examples run its CLI by path)
