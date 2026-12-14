# Getting started, and the commands

## Start developing

Needs [Bun](https://bun.sh), Node 24 and VS Code's `code` command

```sh
bun run dev counter-view          # an example, by its folder name
bun run dev ../my-extension       # any extension folder
```

It installs the dependencies, installs the extension once if VS Code does not have it, points the installed copy at
the sources and serves until stopped. Reload the window once, after the first run

`dev` serves the host modules with a Rust server, and webview pages with a second one that never reloads them;
see [`API.md`](../../API.md#the-dev-server). `build` bundles with Vite, and checks the manifest and the catalogs with
`vscode-dev`

Prebuilt binaries: neither needs Rust. The first `dev` or `build` fetches the binaries of your system (win32, darwin and glibc linux, on x64 and arm64) from
the GitHub release of the same version into the package's `bin/<platform>-<arch>/` (else `~/.vscode-svelte/bin/`), and
checks their sha256; no install script runs, and `vscode-svelte fetch` does it ahead of time. `VSCODE_SVELTE_BINARY_MIRROR` names another base URL, and
`VSCODE_SVELTE_BINARIES_DIR` a folder of the files, for a network that cannot reach GitHub. Only a clone of this
repository, or an unlisted platform, builds them with Cargo, which needs [Rust](https://rustup.rs) and `intellij-svelte`
checked out beside this repository. A built extension holds the native files installed for the building machine alone;
`build` warns naming the other platforms, and how to get theirs

The dev loop is Rust too (`vscode-dev`): it watches, compares contents and keeps the servers running, and starts Node
only for what needs JavaScript (reading `vscode-svelte.config.ts`), in a process that ends
with its answer. Child processes run at below normal priority. A package script that builds and runs `vscode-dev`
directly, as the examples' `dev` does, keeps no Node process alive; `vscode-svelte dev` starts the same binary and
waits for it

## Your own extension

Create one beside this repository, and link it to this checkout (vscode-svelte is not on npm yet)

```sh
bun install && bun link                    # in vscode-svelte, once
cd .. && node vscode-svelte/src/cli.ts init my-extension
cd my-extension && bun link vscode-svelte --save
```

Develop it: from `vscode-svelte`, then reload the window once after the first run

```sh
bun run dev ../my-extension
```

Build it, and package it as a VSIX: from `my-extension`

```sh
bun run build
bun run package
```

An entrypoint registers things with VS Code, and can show a Svelte page

```ts
// entrypoints/main/index.ts
import { window } from "vscode";
import type { ExtensionContext } from "vscode";
import { defineBackground } from "vscode-svelte/entrypoints";
import { showPage } from "vscode-svelte/webview";

function activate({ extensionUri, subscriptions }: ExtensionContext) {
  subscriptions.push(
    window.registerWebviewViewProvider("myExtension.main", {
      resolveWebviewView(view) {
        const page = showPage({ webview: view.webview, extensionUri, page: "main" });
        view.onDidDispose(() => page.dispose());
      }
    })
  );
}

export default defineBackground({ main: activate });
```

```ts
// entrypoints/main/main.ts
import { mount } from "svelte";

import App from "./App.svelte";

mount(App, { target: document.getElementById("app")! });
```

```svelte
<!-- entrypoints/main/App.svelte -->
<script lang="ts">
  import { Button } from "vscode-svelte/components";

  let count = $state(0);
</script>

<Button onclick={() => count++}>Clicked {count} times</Button>
```

More in [`examples/`](../../examples/README.md): `surround-kit`, `quick-docs`, `css-lab` and `link-resolver` are one small extension each for `defineSurround`, `defineSymbolDocs`, `defineCursors` with the CSS value pictures, and the link resolver

## Commands

| Command                 | What it does                                                                             |
| ----------------------- | ---------------------------------------------------------------------------------------- |
| `vscode-svelte install` | Points your installed copy of the extension at its sources; reload the window once       |
| `vscode-svelte dev`     | Serves the webviews, and applies every other change to the installed copy while you edit |
| `vscode-svelte build`   | Builds the extension for packaging, so it needs no build script of its own               |

Coding agents: read [`API.md`](../../API.md)

Each change takes the least disruptive way VS Code has for it

| You edit                                                         | What happens                                                                |
| ---------------------------------------------------------------- | --------------------------------------------------------------------------- |
| A host module                                                    | The entrypoints that import it restart; the others keep running             |
| An added or removed entrypoint                                   | It starts or stops                                                          |
| A Svelte component, a style                                      | Svelte's hot update swaps it in the page, which keeps its state             |
| Any other module a page's mounting module imports                | That module unmounts and mounts again, in the same page                     |
| A public file                                                    | Open pages fetch it again where they show it; no reload                     |
| A file the host reads from the extension's folder                | Copied in; the entrypoints that name it restart                             |
| A contributed theme file, and the files it includes or names     | VS Code reloads the theme                                                   |
| A `.env` file, `tsconfig.json` and the files it extends          | Every entrypoint restarts on a new module runner                            |
| A lockfile                                                       | Entrypoints restart, and so does the pages' server                          |
| The dev servers' Rust sources                                    | They are built again, and `dev` takes the new ones                          |
| Those sources, while `dev` was not running (a linked checkout)   | `dev` builds them first, and stops if it cannot                             |
| `package.json` contributions and the files they name             | VS Code swaps the changed ones in place (see below)                         |
| The pages' Vite or Svelte config                                 | The pages' server starts anew; open pages keep running                      |
| The pages' port                                                  | New pages use it; open ones stay on the old server, policy and script alike |
| The pages' `remote` access (API.md)                              | The pages' server starts anew; open pages keep running                      |
| `vscode-svelte.config.ts`                                        | Applied live: the host modules and the pages' server restart                |
| The loader's options, `runtime/entrypoints` and `runtime/native` | The host modules restart on a new module runner                             |
| The rest of the loader (`runtime`), `runtime/live` included      | Swapped in place: entrypoints, views and registrations stay                 |
| The loader's kernel (`runtime/swap/kernel.cjs`), its web relay   | The loader starts anew in the same extension host (see below)               |
| vscode-svelte's dev tasks (`src/commands`, `src/shared`)         | The next task runs them                                                     |
| `vscode-dev`'s own sources                                       | It builds itself again and hands the extension to the new build             |
| A server or worker entrypoint                                    | Only the entrypoints whose modules name its bundle restart                  |
| The manifest's other keys (`displayName`, `icon`, …)             | Applied live where VS Code allows (see [Manifest](./manifest.md#manifest))  |

A loader module that changes is swapped in place. What it keeps (the views, panels, terminals and registrations on
screen, and the counters and scopes behind them) lives in a store, and every function VS Code or your entrypoints hold
is a stand-in that looks up the newest code by name, so the next call, from an open view or a registered command
included, runs the edited module. The loader's kernel, which makes the stand-ins, and its web relay are the parts that
cannot be swapped under what holds them. A loader that starts anew instead ends what it registered and registers it
again: open panels, views, terminals and output channels of your extension start afresh. The same happens when a change
to what the store holds raises its version (`CORE_VERSION`). A change that does not load leaves what runs as it is

All of these need `vscode-svelte dev`, which an extension without webviews runs too, and an extension without code,
such as a theme: its installed copy gets the loader as its `main`. Reload the window once after the first run
