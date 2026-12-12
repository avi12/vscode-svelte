# Examples

Small VS Code extensions that use vscode-svelte the way an extension does (`vscode-svelte`, `vscode-svelte/entrypoint`, `vscode-svelte/webview`,
`vscode-svelte/page`, `vscode-svelte/window`, `vscode-svelte/native`, `vscode-svelte/components`, `vscode-svelte/guard`)
They live in the repository only, as workspaces of its `package.json`

## Run one

Once, from the repository root: `bun install`
The scripts run the command line through the linked package (`node ./node_modules/vscode-svelte/src/cli.ts`), since
Bun does not link the root package's command into its workspaces

Then, in the example's folder:

1. `bun run package`: `vscode-svelte build` writes `out/`, then `bunx @vscode/vsce package --no-dependencies` packs it
2. Install the `.vsix` once: `code --install-extension <name>-0.0.1.vsix`
3. `bun run install:dev`: `vscode-svelte install` points the installed copy at these sources
4. Reload the window once
5. `bun run dev`: `vscode-dev` (what `vscode-svelte dev` runs) serves the webviews with hot module replacement and applies manifest,
   dependency and configuration changes

From then on, an edit to a host module swaps that module in the running extension, an edit to a Svelte component
updates it in its page, and an edit to a contributed theme reloads the theme
`bun run check` type checks the host and the pages

## The examples

| Example           | What it shows                                                                                                                                                                          |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `counter-view`    | A webview view in its own activity bar container: the host keeps the count, the page asks for it on mount and again on `onHostSwap`, and keeps its own state across a host swap        |
| `theme-lab`       | A contributed color theme that reloads as you edit it, a webview of `--vscode-*` swatches that follow the theme with no messages, and a status bar item of the theme kind              |
| `host-only`       | No webviews and no configuration file: a command, a status bar item and TODO highlights, redrawn in `activate` so a swap shows at once                                                 |
| `editor-tabs`     | A custom text editor for `*.palette.json` files and a webview panel previewing them: two pages sharing components, and a panel that reopens after a host swap                          |
| `bookmark-tree`   | No webviews: line bookmarks in a tree view with a badge and item actions, shaped by settings that apply live                                                                           |
| `language-lab`    | No webviews: a contributed language with completions, hovers, diagnostics, quick fixes, CodeLens and editor previews (`defineEditorPreviews`)                                          |
| `surround-kit`    | No webviews: "Surround with <Component>" on a selection, with the component's import added (`defineSurround`, `importFrom`)                                                            |
| `gutter-lab`      | No webviews: gutter icons with a popup, CodeLens and line-number menu, a blame-like text column and colour squares (`defineMarkers`, `defineGutterText`, `defineColors`)               |
| `quick-docs`      | No webviews: documentation of a library's tags, props, values and CSS properties with links, a prop documented by its type, and the Svelte server's rows enriched (`defineSymbolDocs`) |
| `css-lab`         | No webviews: CSS values that draw themselves on hover (`vscode-svelte/css-values`, `vscode-svelte/markdown`) and custom cursor names (`defineCursors`)                                 |
| `link-resolver`   | No webviews: the MDN and own-platform links of a CSS property from the one resolver the symbol docs use (`vscode-svelte/doc-links`)                                                    |
| `platform-apis`   | No webviews: tasks, a terminal, tests, source control, comments, a chat participant, a language model tool and secrets                                                                 |
| `terminal-lab`    | No webviews: a command opens a terminal running a configurable agent CLI, and `Ctrl+Alt+K` types the selection into it as `@path#L10-20` (`createTerminal`, `selectionReference`)      |
| `ui-kit`          | The components of `vscode-svelte/components` and the native UI a page calls through `vscode-svelte/window` and the host makes with `vscode-svelte/native`                              |
| `graphics`        | A WebGL cube (shaders as `?raw`, a texture as `?url`) and a 2D canvas chart that keep running while their drawing code, data and shaders are edited                                    |
| `markdown-badges` | An ES module extension: a Markdown preview plugin, a public API, `lazyActivation` and TypeScript integration tests with a workspace                                                    |
| `notebook-lab`    | A notebook and a read-only editor whose contributions come from code, and `.node.ts` and `.web.ts` entrypoints                                                                         |
| `repo-radar`      | Web requests and timers that survive swaps, a page's own `csp` and `options`, and a template file the host reads                                                                       |

## Shared by the examples

- `tsconfig.base.json`: the compiler options; each example's `tsconfig.json` (host: Node and VS Code types) and
  `entrypoints/tsconfig.json` (DOM and webview types) extend it
- An example with webviews keeps its messages in `utils/`: `messages.ts` holds the message names as plain constants,
  and `protocol.ts` the `zod/mini` schemas, the types inferred from them and the guards the receiving side validates
  with, so a page that only sends carries no validation code
- A page's `main.ts` acquires the VS Code API once and hands the app a typed link to the host as a prop

| File                                       | Holds                                                                      |
| ------------------------------------------ | -------------------------------------------------------------------------- |
| `entrypoints/<name>.ts`, `<name>/index.ts` | A host entrypoint, which wires the small modules in `utils/`               |
| `entrypoints/<name>/main.ts`               | The webview page `<name>`                                                  |
| `components/`                              | What several pages share (`editor-tabs`)                                   |
| `utils/ids.ts`                             | The identifiers `package.json` contributes                                 |
| `assets/`                                  | Files `package.json` or the sources reference (`counter-view`)             |
| `vite.config.ts`                           | The pages' Vite config, with webviews; vscode-svelte sets its root         |
| `vscode-svelte.config.ts`                  | With webviews, the port they are served from; the other examples have none |

The pages are served on port 5174 (`counter-view`), 5175 (`theme-lab`), 5176 (`editor-tabs`), 5177 (`ui-kit`) and 5178 (`repo-radar`), so all can run at once
