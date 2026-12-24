# vscode-svelte

<img src="assets/logo.svg" alt="The vscode-svelte logo" width="96" height="96">

[![npm](https://img.shields.io/npm/v/vscode-svelte?logo=npm)](https://www.npmjs.com/package/vscode-svelte)
[![CI](https://img.shields.io/github/actions/workflow/status/avi12/vscode-svelte/ci.yml?branch=main&logo=github&label=CI)](https://github.com/avi12/vscode-svelte/actions/workflows/ci.yml)
[![license](https://img.shields.io/github/license/avi12/vscode-svelte)](LICENSE)

Live development for a VS Code extension with Svelte webviews, the counterpart of `intellij-svelte dev`: edits swap
in only what changed, never a window reload

- **Svelte and TypeScript**: pages are Svelte 5 components, the host is TypeScript, both typed against VS Code's API
- **Live as you type**: `dev` swaps an edited host module, updates a component in its page and applies manifest changes
- **Native components**: buttons, menus and dialogs a page asks the host to show, which look like VS Code's own
- **Manifest from code**: commands, views, languages, themes and more are declared next to the code that handles them
- **Web too**: the same extension runs in the web extension host with `dev --web`. Writing the extension inside vscode.dev itself is planned: [design](docs/design/web-dev.md)
- **Sandbox**: `dev --sandbox` runs the loop in a VS Code of its own (profile under `.vscode-svelte/sandbox/`), closed by its process id

## An extension in one file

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

The page it shows is a Svelte component, mounted by `entrypoints/main/main.ts`

```svelte
<!-- entrypoints/main/App.svelte -->
<script lang="ts">
  import { Button } from "vscode-svelte/components";

  let count = $state(0);
</script>

<Button onclick={() => count++}>Clicked {count} times</Button>
```

## Quick start

You need [Bun](https://bun.sh), Node 24 and VS Code's `code` command. No Rust: installing `vscode-svelte` also fetches the
dev servers and `build` tools for your system (Windows, macOS and Linux glibc, x64 and arm64) from the GitHub release of
the same version, the first time a command needs them (no install script runs), checked against the sha256 the package
lists; `vscode-svelte fetch` does it ahead of time (`--target linux-x64 --target darwin-arm64`, or `--target all`, for other
systems' binaries; `VSCODE_SVELTE_TARGET` sets the default). Behind a firewall, `VSCODE_SVELTE_BINARY_MIRROR` names another base
URL for them, and `VSCODE_SVELTE_BINARIES_DIR` a folder of the downloaded files

```sh
bunx vscode-svelte init my-extension
cd my-extension && bun install
bun run dev
```

`dev` installs the extension once if VS Code does not have it, points the installed copy at the sources and serves
until stopped; reload the window once after the first run, then edit `entrypoints/` and watch the sidebar view change
without a reload. `bun run build` and `bun run zip` make the VSIX

### Add to an existing extension

`bun add -d vscode-svelte`, then follow the [getting started guide](docs/guide/getting-started.md)

### Try an example

From a clone of this repository (`bun install` once), which also builds the dev servers with Cargo ([Rust](https://rustup.rs),
and `intellij-svelte` checked out beside it) on a platform without prebuilt ones

```sh
bun run dev counter-view          # an example, by its folder name
bun run dev ../my-extension       # any extension folder
```

To work on vscode-svelte itself: `bun link` here, then `bun link vscode-svelte --save` in the extension

## Examples

Start with a showcase, each with a README of its own

| Showcase                                          | Shows                                                                     |
| ------------------------------------------------- | ------------------------------------------------------------------------- |
| [counter-view](examples/counter-view/README.md)   | A Svelte page in a sidebar view that keeps its state across host swaps    |
| [ui-kit](examples/ui-kit/README.md)               | Every component, and the native UI a page calls through the host          |
| [language-lab](examples/language-lab/README.md)   | A contributed language with completions, hovers, diagnostics, quick fixes |
| [platform-apis](examples/platform-apis/README.md) | Tasks, a terminal, tests, source control, comments, a chat participant    |
| [graphics](examples/graphics/README.md)           | A WebGL cube and a canvas chart that keep running while you edit them     |

The rest each teach one thing; all sixteen are listed in [examples/](examples/README.md)

## Project layout

| In the extension folder | Holds                                                                    |
| ----------------------- | ------------------------------------------------------------------------ |
| `entrypoints/`          | The host entrypoints and the webview pages                               |
| `assets/`               | Files the sources import, which Vite processes, and the manifest's icons |
| `components/`           | Svelte components shared between pages                                   |
| `utils/`                | All other shared code                                                    |
| `public/`               | Files served and built as they are                                       |

`@/` imports resolve from the extension folder; the type checker reads it from `"paths": { "@/*": ["./*"] }`

## Commands

| Command                 | What it does                                                                             |
| ----------------------- | ---------------------------------------------------------------------------------------- |
| `vscode-svelte install` | Points your installed copy of the extension at its sources; reload the window once       |
| `vscode-svelte dev`     | Serves the webviews, and applies every other change to the installed copy while you edit |
| `vscode-svelte build`   | Builds the extension for packaging, so it needs no build script of its own               |

## Documentation

| Guide                                                           | Covers                                                                       |
| --------------------------------------------------------------- | ---------------------------------------------------------------------------- |
| [Getting started](docs/guide/getting-started.md)                | `dev` in detail, creating an extension, the commands                         |
| [Language support](docs/guide/language-support.md)              | which JavaScript and CSS you can use, and what an older VS Code gets instead |
| [Manifest and publishing](docs/guide/manifest.md)               | contributions, the manifest, integration tests, publishing, public API       |
| [Publishing](docs/guide/publishing.md)                          | Marketplace and Open VSX, one package per target, `web`                      |
| [Web APIs and hot swaps](docs/guide/web-apis.md)                | renderers, page loading, state, graphics, requests, timers across swaps      |
| [Entrypoints](docs/guide/entrypoints.md)                        | entrypoint kinds, folders, previews in the editor, cursors, symbol docs      |
| [More kinds and native surfaces](docs/guide/extension-kinds.md) | language features, platform surfaces, ES module and web extensions           |
| [Native UI from a page](docs/guide/native-ui.md)                | what a page may ask the host, the VS Code API in a page, own shell           |
| [Components and styling](docs/guide/components.md)              | the components, text children, styling, accessibility, custom properties     |
| [Host swaps, PADE and localization](docs/guide/host-swaps.md)   | what a swap keeps, `vscode-svelte/pade`, `vscode-svelte/i18n`                |
| [Terminals](docs/guide/terminal.md)                             | agent terminals found by name, selection references, kept across swaps       |
| [The gutter](docs/guide/gutter.md)                              | icons with clicks and menus, a text column, colour squares, VS Code's limits |
| [Title bar](docs/guide/title-bar.md)                            | buttons with states in title bars and the status bar, what VS Code allows    |

The full reference is [API.md](API.md); coding agents start there

## Contributing

Bug reports and pull requests are welcome: see [`CONTRIBUTING.md`](CONTRIBUTING.md). Report a security problem
privately, as [`SECURITY.md`](SECURITY.md) says

## License

[Apache-2.0](LICENSE). If you redistribute it, include the credit in [`NOTICE`](NOTICE)
