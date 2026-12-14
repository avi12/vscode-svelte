# Developing an extension inside vscode.dev

Status: a feasibility study, not a plan of record. Nothing here is built, and none of it is part of 0.0.1. A mark
**(unknown)** is something I could not settle without trying it in a real vscode.dev window

## The goal

A user opens vscode.dev (or github.dev), writes a vscode-svelte extension in a virtual workspace (`vscode.dev/github/<owner>/<repo>`,
a local folder through the File System Access API), and sees each edit applied to the running extension (commands, providers,
Svelte pages) with no window reload and nothing installed on their machine

## What exists today

`vscode-svelte dev --web` already runs an extension in the **web worker extension host**, with hot swapping, but only
against `@vscode/test-web` on the developer's machine. It splits cleanly in two:

| Half                                                                                                                                                                                                                                                                                                            | Where it runs                 | Native?                                        |
| --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------- | ---------------------------------------------- |
| Compile and serve: bundle the host modules, serve pages, watch files, relay changes (`vscode-dev`, `vscode-hot`, `vscode-web`, `vscode-relay`, the `web-bridge` Node process, Vite and Rolldown)                                                                                                                | the developer's machine       | **Yes**: Rust servers and native bundlers      |
| Run: a loader and a session in the worker that fetch compiled modules from the bridge and evaluate them as functions (not as ES module URLs, so old versions are freed), plus the registration tracking that swaps a changed entrypoint in place (`src/runtime/web/`, `src/runtime/host/`, `src/runtime/live/`) | the web worker extension host | No: plain TypeScript, already runs in a worker |

So the browser half exists. What a vscode.dev-only loop needs is the compile-and-serve half re-hosted in the browser, and a
different way to deliver the plugin and its pages

## (a) The native parts and their browser equivalents

| Native part                                            | Job                                      | In-browser replacement                                                                                                                                                                | Notes                                                                                                                                                                              |
| ------------------------------------------------------ | ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Svelte compiler hook                                   | `.svelte` to JS                          | `svelte/compiler`, pure JavaScript                                                                                                                                                    | Runs in a worker today's browsers load. Fine                                                                                                                                       |
| Rolldown / esbuild                                     | TypeScript and the module graph          | `esbuild-wasm` (about 10 MB), or `oxc` / `swc` WebAssembly for the transform plus our own resolver                                                                                    | A virtual-file-system plugin reads `workspace.fs`. Fine, but download size is a cost                                                                                               |
| `npm install`                                          | dependencies                             | none; resolve bare imports to a CDN (`esm.sh`, `jsdelivr`) with the versions of `package.json`                                                                                        | **(unknown)**: whether the extension host worker may `fetch` those hosts (CORS yes, CSP not checked). Native addons and anything using Node builtins cannot work                   |
| `vscode-web` pages server (Vite, HMR over a WebSocket) | serves the page, hot updates a component | the page's code is built in the worker and delivered inside the webview; hot updates go over `webview.postMessage`, with Svelte 5's compile-time `hmr` option for state-keeping swaps | The hardest piece, see (b)                                                                                                                                                         |
| `vscode-hot` file watching                             | what changed                             | `workspace.createFileSystemWatcher` and `workspace.onDidChangeTextDocument`                                                                                                           | **(unknown)** how reliably virtual file systems (GitHub Repositories, File System Access) fire watcher events; edits of an open document are certain, edits made elsewhere are not |
| `vscode-relay`, `vscode-dev` orchestration             | wiring, process lifetime                 | not needed: one worker, no processes                                                                                                                                                  |                                                                                                                                                                                    |
| The installer (`vscode-svelte install`)                | points a desktop VS Code at the sources  | none: see (b)                                                                                                                                                                         |                                                                                                                                                                                    |

Nothing in the hot path _has_ to be native. The native servers are there for speed and for the desktop; each job has a
pure JavaScript or WebAssembly counterpart, at a cost in size and start time

## (b) How the edited extension is loaded without installing it

A second extension cannot be installed live, and a web extension host runs only the extensions it was started with. So the
plugin under development is not a separate extension. A **helper extension** ("vscode-svelte web dev"), published to the
marketplace like any web extension, does all of it inside its own extension host:

1. It watches the workspace through `workspace.fs` and the watcher events
2. It compiles the plugin's TypeScript and Svelte in a worker with the browser toolchain above
3. It evaluates the plugin's `background.ts` and entrypoints in its own host with the existing web loader, handing the
   plugin the helper's `ExtensionContext` and a `vscode` module that records every registration. The runtime already does
   this for `dev --web` (registrations are tracked per entrypoint and swapped in place), which is the strongest piece of reuse
4. It shows the plugin's pages in webviews it creates

**Whether `eval` of fetched code is allowed in vscode.dev's worker host (unknown).** `dev --web` against `test-web` works,
which proves nothing for vscode.dev's content security policy. If evaluation is blocked, the loader has to use a blob URL
and `import()`, which brings back the leak of old module versions that function evaluation avoids

### What can and cannot be applied live

VS Code reads _contributions_ from the extension's `package.json` once, when the extension host starts. The helper's
manifest is fixed when it is published, and the user's `package.json` is just a file in the workspace. So:

| Applies live                                                                                                                                                                                                      | Does not, and why                                                                                                                                       |
| ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Command **handlers** for command ids the helper declared; any command run by id, `commands.executeCommand`                                                                                                        | A new command in the Command Palette, a keybinding, a menu entry: they are manifest data                                                                |
| Every provider registered through the API (hover, completion, code actions, diagnostics, code lens, inlay hints, formatters, decorations, status bar items, tree data for a declared view, text document content) | New views and view containers, languages, grammars, themes, icon themes, snippets, walkthroughs, customEditors, configuration schema, activation events |
| Webview content, titles and descriptions of views the helper declared; `view.title` at run time                                                                                                                   | Custom editors: the `viewType` must be in the manifest                                                                                                  |
| Status bar items, quick picks, output channels, terminals                                                                                                                                                         | Anything that needs the plugin's own `package.json` read by VS Code                                                                                     |

Workarounds, each with a cost:

- The helper declares a generous set of placeholders (a view container with several webview views, a pool of command ids
  `vsvelte.slot.1..N`), and a single palette command "Run plugin command..." that lists the plugin's dynamic commands. Titles
  of palette entries stay static, so a plugin author sees `Slot 3`, not `Say Hello`
- Manifest-level features are checked, not applied: the helper compares the plugin's `package.json` with what it could
  apply, and says what needs a real install (the same message `dev` prints today for what a reload applies)

So a plugin authored this way is a faithful _preview_ of code, providers and pages, and an incomplete one of contributions.
The finished extension must still be built and tried installed

## (c) Which target first

| Target                                                         | Extension host                                          | Verdict                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| -------------------------------------------------------------- | ------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Codespaces / remote** (browser UI, Node host in a container) | A real Node host on Linux                               | The realistic first target. The desktop dev loop already runs there in principle: the prebuilt Linux binaries are published, the host is Node, and VS Code maps `localhost` webview requests through port forwarding. **(unknown)**: that `vscode-svelte install` can point the remote server's extension folder at the sources, and how webview port mapping treats our pages server. A few days to verify and document, no new code expected |
| **github.dev**                                                 | Web worker only, like vscode.dev (no terminal, no Node) | Same problem as vscode.dev, so it comes with the browser loop, not before it                                                                                                                                                                                                                                                                                                                                                                   |
| **vscode.dev**                                                 | Web worker only                                         | The goal, and the expensive one                                                                                                                                                                                                                                                                                                                                                                                                                |

## (d) Staged plan

| Stage | What                                                                                                                                                                                                           | Effort       | Risk                                                                                                                                                                           |
| ----- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0     | Done: `dev --web` with a local `test-web`                                                                                                                                                                      | none         | none                                                                                                                                                                           |
| 1     | Codespaces: verify `init`, `dev`, `install` in a Codespace, fix what breaks, document                                                                                                                          | 2 to 4 days  | the remote install path (unknown)                                                                                                                                              |
| 2     | The in-browser compiler: a module that turns a virtual file system into compiled modules (`svelte/compiler`, a TypeScript transform, a resolver over `workspace.fs` and a CDN), tested in Node and in a worker | 2 to 3 weeks | download size; CDN dependencies cannot cover native packages                                                                                                                   |
| 3     | The helper extension for code only: watch, compile, evaluate in the helper's host through the existing loader, swap by entrypoint, placeholders and the dynamic-command picker                                 | 2 to 3 weeks | whether `eval` is allowed (unknown); watcher behaviour of virtual file systems (unknown)                                                                                       |
| 4     | Pages: build a page in the worker, deliver it into the webview without a server (inline module or `blob:`), hot update over `postMessage` with Svelte's `hmr`                                                  | 2 to 4 weeks | the webview's content security policy and resource rules on vscode.dev (unknown); webviews cannot register a service worker, so the idea of serving modules through one is out |
| 5     | Error overlay, pinning CDN versions, offline cache, the `vscode.dev/github/...` flow, docs                                                                                                                     | 1 to 2 weeks | none large                                                                                                                                                                     |

A first useful slice is stage 2 plus stage 3 (code and providers, no pages), about a month of focused work. All five come to
two to three months

## Verdict

Feasible in the browser, not trivial. The run half already exists and already works in a web worker; the compile half has
pure JavaScript or WebAssembly counterparts for everything except installing native packages. Contributions are static
manifest data, so a vscode.dev loop applies code, providers and pages live but not the manifest. Codespaces is a cheap first
step; github.dev and vscode.dev are the same, harder, target. It must not block 0.0.1
