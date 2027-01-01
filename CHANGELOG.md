# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project follows [Semantic Versioning](https://semver.org/)

## [Unreleased]

## [0.0.4]

### Added

- `chrome.runtime.setUninstallURL` (an `http` or `https` URL kept in the global storage; `vscode-svelte build` writes `out/uninstall-url.cjs` for a `vscode:uninstall` script that opens it at the next start of VS Code)
- `chrome.management.onInstalled`, `onUninstalled`, `onEnabled` and `onDisabled`, found by comparing `extensions.all` on each change; `ExtensionInfo` gains `installType` and `vendor`
- `vscode-svelte dev --sandbox [--vscode-version <version>]` runs the dev loop in a VS Code of its own, opened on the extension, whose user data and extensions are under `.vscode-svelte/sandbox/` (git-ignored), so the real profile is never touched; it is started and closed by its process id only
- A build error in a hot swap shows as a notification that closes itself on the next good swap, and is written to `.vscode-svelte/dev/problems.jsonl` in the shape of intellij-svelte's problem feed (`raised`, then `recovered`); each good swap prints `applied host: ...` and updates `last-applied.json` and `recent-applied.json` beside it
- `SymbolKind` has `CSS_FUNCTION`, `CSS_AT_RULE`, `CSS_PSEUDO` and `CSS_UNIT`, and the CSS documentation has a sentence and a link for each function, at-rule, pseudo-class, pseudo-element and unit, beside about 1,280 more keywords
- A built extension keeps the names of classes and functions, so `error.name` and a registry by class name read as in `dev`; bundles grow by 2 to 3 %, and `output.keepNames: false` in the Vite config turns it off
- `vscode-svelte/es` has the types of `.csv`, `.yaml`, `.toml`, `.xml`, `.graphql`, `.glsl`, `.wgsl` and other text files imported with `{ type: "text" }`
- The CSS value pictures read what the standards have now: colors of every space, `color-mix()` and relative colors, gradients in any color space, `linear()`, `shape()`, `corner-shape`, the `translate`, `rotate` and `scale` properties, and `calc()` and container units

### Changed

- A gradient or a transform that holds a `var()` or `currentcolor` has no picture, where it had one in wrong colors
- A function or a number with a unit in CSS is a `CSS_FUNCTION` or `CSS_UNIT` symbol, no longer a `CSS_VALUE`; a doc written for it as a `CSS_VALUE` is still found
- After a swap, work still running from the old code (a fetch, a stream, a timer) calls what its imports export now, not the old versions: the old instance's exports are pointed at the new one's
- `chrome.runtime.onSuspend` fires once, when the extension really stops, and waits up to 1.5 s for listeners that return a promise; a dev hot swap no longer fires it
- With `"sideEffects": false`, `build` keeps what a module of the extension does when it is loaded by `import()` alone; it was dropped without a word where it used what the module declares
- In `dev`, host modules imported side by side wait for a top-level `await` together, so one that waits for the next no longer hangs the extension
- An import with `{ type: "json" }` gives the value as the default export alone, as the standard has it, so `build` refuses `import { version } from "./data.json" with { type: "json" }`: write `import data from` with the attribute, or leave the attribute out

## [0.0.3]

### Fixed

- Host modules of one import cycle that are imported at the same time no longer hang in `dev`
- `build` no longer warns of an API a VS Code lacks when only a text of the module names it
- On Windows, a package installed in a deep folder keeps its binaries in `~/.vscode-svelte/bin`, where Windows can start them
- A class field with no value (`name;`) of a `.ts` file is there in a built extension and in the pages, and the others are defined, not assigned, also where `tsconfig.json` names no `target`
- `pade-ide-bridge` was a dependency installed from GitHub, which pnpm refuses in a subdependency and npm cannot verify; its build now ships inside the package (`src/vendor/`)
- `vscode-svelte pack` fails a tarball whose dependencies are `git:`, `github:`, `file:` or `link:` specifiers, naming the dependency

## [0.0.2]

### Changed

- The package's dependencies are caret ranges (`vite` `^8.4.2`, `es-module-lexer` `^3.0.5`, the rest at the version in use), so an installer that holds back versions younger than a day still resolves them
- `events`, `pathe`, `yauzl` and `yazl` are no longer dependencies: web bundles use shims written here, and the tests write their own zip

### Changed

- `chrome.runtime.onSuspend` fires once, when the extension really stops, and waits up to 1.5 s for listeners that return a promise; a dev hot swap no longer fires it

### Security

- Every `vite` range is `^8.4.2` or newer (`^8.4.3` in the examples and the `init` template), so a version with CVE-2026-140097 (remote code execution through `__vite-browser-external`, fixed in 8.3.7) cannot satisfy it

## [0.0.1]

### Added

- First release: live development for VS Code extensions with Svelte webviews, the `vscode-svelte` command line
  (`init`, `dev`, `build`, `zip`, `submit`, `check`, `install`, `test`) and the file-based entrypoints of
  `vscode-svelte/entrypoints`
- One npm package: the first command that needs the prebuilt dev servers fetches those of the machine's platform from the GitHub
  release of the same version (no install script), verified by the sha256 in `binaries.json`; `vscode-svelte fetch` does it ahead
- `migrations.json`, which `svelte-fw-migrate` reads to move an extension to these names

[Unreleased]: https://github.com/avi12/vscode-svelte/compare/v0.0.1...HEAD
[0.0.1]: https://github.com/avi12/vscode-svelte/releases/tag/v0.0.1
