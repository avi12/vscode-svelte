# vscode-svelte

Live development for a VS Code extension with Svelte webviews, the counterpart of `intellij-svelte dev`: edits swap
in only what changed, never a window reload

| Command                 | What it does                                                                             |
| ----------------------- | ---------------------------------------------------------------------------------------- |
| `vscode-svelte install` | Points your installed copy of the extension at its sources; reload the window once       |
| `vscode-svelte dev`     | Serves the webviews, and applies every other change to the installed copy while you edit |
| `vscode-svelte build`   | Builds the extension for packaging, so it needs no build script of its own               |

Each change takes the least disruptive way VS Code has for it

| You edit                                                            | What happens                                                    |
| ------------------------------------------------------------------- | --------------------------------------------------------------- |
| A host module                                                       | The entrypoints that import it restart; the others keep running |
| An added or removed entrypoint                                      | It starts or stops                                              |
| A Svelte component, a style                                         | Svelte's hot update swaps it in the page, which keeps its state |
| Any other module a page's mounting module imports                   | That module unmounts and mounts again, in the same page         |
| A public file                                                       | Nothing reloads; pending until you reload the page              |
| A contributed theme file                                            | VS Code reloads the theme                                       |
| A `.env` file, `tsconfig.json`, the host Vite config                | Every entrypoint restarts on a new module runner                |
| A lockfile                                                          | Every entrypoint restarts on a new module runner                |
| `package.json` contributions, `vscode-svelte.config.ts`, the loader | Nothing reloads; pending until you reload the window            |
| The pages' server settings, such as their Vite config               | Nothing restarts; pending until `dev` is started again          |

The last two need `vscode-svelte dev`, which an extension without webviews runs too, and an extension that is active:
one not activated yet takes the change when the window next reloads. VS Code reads a manifest again only when the
window loads. A changed `name` or `publisher` is another
extension: package and install it. Changes to vscode-svelte's own command line take effect when `dev` is next started

A page never reloads itself. Only a page that never started, which shows nothing, is loaded again through the host: a
page shown by `showPage`, or with a `createWindowBridge` that receives its messages, gets this

## Previews

A webview is blank until its page's script has run. `showPage` and `showPageInset` take `preview`, HTML shown from the
first paint; the page removes it with `removePreview` of `vscode-svelte/page` once it shows the real thing

## State across hot swaps

A shown view keeps its page across a swap (a changed shell waits for the window's reload), an inset the next version
asks for at the same place stays as it is, and a remounted page gets back what was typed in it.

A swapped host module starts over. `swapMemory(name)` of `vscode-svelte/entrypoint` keeps plain data for the next
version: `keep` it in a disposable or `deactivate`, `take` it in `activate`, and check what comes back

## Pages between editor lines

`showPageInset` of `vscode-svelte/inset` shows a page between the lines of an editor. It uses VS Code's proposed
[`editorInsets`](https://github.com/microsoft/vscode/issues/85682) API, so the Marketplace does not take such an
extension. It returns `undefined` unless both are set, so show the page somewhere else then

1. `"enabledApiProposals": ["editorInsets"]` in the extension's `package.json`
2. `"enable-proposed-api": ["publisher.name"]` in VS Code's `argv.json` (the command **Preferences: Configure Runtime
   Arguments**), then quit VS Code and start it again

## Entrypoints

An extension wires no entry module: `build` and the development loader discover the `entrypoints` folder and make VS
Code's single `activate` and `deactivate`

| File                          | What it is                                                             |
| ----------------------------- | ---------------------------------------------------------------------- |
| `entrypoints/<name>.ts`       | A host entrypoint                                                      |
| `entrypoints/<name>/index.ts` | The same, as a folder                                                  |
| `entrypoints/<name>/main.ts`  | The webview page `<name>`, served and built; may sit beside `index.ts` |

A file with a further dot (`x.test.ts`, `x.d.ts`, `vite.config.ts`) and a folder with neither entry are left alone

```ts
import { StatusBarAlignment, window } from "vscode";
import { defineExtension } from "vscode-svelte/entrypoint";

export default defineExtension({
  activate({ subscriptions }) {
    const item = window.createStatusBarItem(StatusBarAlignment.Left);
    item.show();
    subscriptions.push(item);
  }
});
```

### Folders

| In the extension folder | Holds                                                                    |
| ----------------------- | ------------------------------------------------------------------------ |
| `entrypoints/`          | The host entrypoints and the webview pages                               |
| `assets/`               | Files the sources import, which Vite processes, and the manifest's icons |
| `components/`           | Svelte components shared between pages                                   |
| `utils/`                | All other shared code                                                    |
| `public/`               | Files served and built as they are                                       |

`@/` imports resolve from the extension folder, in host modules and pages, in development and builds, with no Vite
setup. The type checker still needs it in the extension's `tsconfig.json`: `"paths": { "@/*": ["./*"] }`. An
extension that maps `@/` elsewhere sets `rootAlias: false`. Nothing is auto-imported

### Public files

A file in `public/` keeps its name and bytes, as in [WXT](https://wxt.dev/guide/essentials/assets): `dev` serves it
from the server's root, and `build` copies it into `out/pages`, which is emptied first, so a name `build` also writes
(`<page>.js`, `<page>.css`) is overwritten. A webview loads local files only by a
[webview URI](https://code.visualstudio.com/api/extension-guides/webview#loading-local-content):

| Where           | How to load `public/logo.svg`                                                         |
| --------------- | ------------------------------------------------------------------------------------- |
| A page's script | `publicUrl("/logo.svg")` from `vscode-svelte/page`                                    |
| A stylesheet    | `url("/logo.svg")`                                                                    |
| The host        | `publicUrl({ webview, extensionUri, file: "logo.svg" })` from `vscode-svelte/webview` |
| `package.json`  | Its own path, `public/logo.svg`, which `.vscodeignore` must then keep                 |

### How each kind maps to VS Code's documentation

| Define function, from `vscode-svelte/entrypoint`                    | VS Code concept                                    | Contribution point           |
| ------------------------------------------------------------------- | -------------------------------------------------- | ---------------------------- |
| `defineExtension({ activate, deactivate })`                         | [Extension entry file][anatomy]                    | Any                          |
| `defineCommand({ command, callback, thisArg })`                     | [`commands.registerCommand`][command]              | [`commands`][c-commands]     |
| `defineWebviewViewProvider({ viewId, createProvider, options })`    | [`window.registerWebviewViewProvider`][window-api] | [`views`][c-views]           |
| `defineCustomEditorProvider({ viewType, createProvider, options })` | [`window.registerCustomEditorProvider`][editors]   | [`customEditors`][c-editors] |

`createProvider(context)` is the one addition: it makes the provider on activation, with the
[`ExtensionContext`][context]

Every other API is called inside `defineExtension`'s `activate`, as documented: [webview panels][webview],
[tree views][tree], [virtual documents][documents], [language features][language], [tasks][tasks], [testing][testing],
[source control and comments][scm], [chat participants][chat], [language model tools][tools] and
[notebooks][notebooks]

[anatomy]: https://code.visualstudio.com/api/get-started/extension-anatomy
[command]: https://code.visualstudio.com/api/extension-guides/command
[window-api]: https://code.visualstudio.com/api/references/vscode-api#window
[editors]: https://code.visualstudio.com/api/extension-guides/custom-editors
[c-commands]: https://code.visualstudio.com/api/references/contribution-points#contributes.commands
[c-views]: https://code.visualstudio.com/api/references/contribution-points#contributes.views
[c-editors]: https://code.visualstudio.com/api/references/contribution-points#contributes.customEditors
[context]: https://code.visualstudio.com/api/references/vscode-api#ExtensionContext
[webview]: https://code.visualstudio.com/api/extension-guides/webview
[tree]: https://code.visualstudio.com/api/extension-guides/tree-view
[documents]: https://code.visualstudio.com/api/extension-guides/virtual-documents
[language]: https://code.visualstudio.com/api/language-extensions/programmatic-language-features
[tasks]: https://code.visualstudio.com/api/extension-guides/task-provider
[testing]: https://code.visualstudio.com/api/extension-guides/testing
[scm]: https://code.visualstudio.com/api/extension-guides/scm-provider
[chat]: https://code.visualstudio.com/api/extension-guides/ai/chat
[tools]: https://code.visualstudio.com/api/extension-guides/ai/tools
[notebooks]: https://code.visualstudio.com/api/extension-guides/notebook
[activation]: https://code.visualstudio.com/api/references/activation-events
[extensions-api]: https://code.visualstudio.com/api/references/vscode-api#extensions

### Lifecycle

- [Activation events][activation] and every contribution stay hand-written in `package.json`; they activate the
  extension, and with it every entrypoint. An entrypoint cannot have activation events of its own
- Entrypoints have no order among them, so none may rely on another having activated. One that throws is logged and
  does not stop the others
- An entrypoint's `context.subscriptions` is disposed after its `deactivate`. Under the loader it is its own array; in
  the built extension it is VS Code's, which disposes it on shutdown
- The properties of the objects the `activate` functions return make up the extension's [`exports`][extensions-api]; a
  returned value that is not an object is dropped, and of two properties with one name only one stays
- What an entrypoint registers later, in a callback it passed to VS Code or in a module only it imports, is its own.
  A registration made from a provider method in a module several entrypoints share belongs to the nearest caller only
  one of them imports, and otherwise lasts until the extension stops
- What VS Code keeps for the whole extension, such as `context.environmentVariableCollection` or stored state, is not
  undone on a restart

## Native UI from a page

`vscode-svelte/window` calls VS Code's own UI from a page, under VS Code's names and with the signatures of
`@types/vscode`. Each call returns a promise

```ts
import { env, window } from "vscode-svelte/window";

const fruit = await window.showQuickPick(["Apple", "Banana"], { placeHolder: "Pick a fruit" });
await env.clipboard.writeText(fruit ?? "");
```

| Namespace  | Functions                                                                                                                                               |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `window`   | `showQuickPick`, `showInputBox`, `showInformationMessage`, `showWarningMessage`, `showErrorMessage`, `showOpenDialog`, `showSaveDialog`, `withProgress` |
| `env`      | `clipboard.readText`, `clipboard.writeText`, `openExternal`                                                                                             |
| `commands` | `executeCommand`                                                                                                                                        |

Unlike VS Code's: URIs are strings; there is no `validateInput`, `onDidSelectItem`, icon or item button;
`ProgressLocation` and `QuickPickItemKind` come from the same module

### What a page may ask

A page may ask nothing unless its `showPage` allows it, so each view, panel and custom editor names its own

```ts
showPage({
  webview,
  extensionUri,
  page: "controls",
  onDidDispose: view.onDidDispose,
  allow: {
    methods: ["window.showQuickPick", "env.openExternal"],
    commands: ["uiKit.greet"],
    externalSchemes: ["https"]
  }
});
```

- `methods` names the calls; `commands.executeCommand` is allowed only for the command ids in `commands`. The page
  chooses the arguments and receives the result, so allow no command that is unsafe with either
- `env.openExternal` opens `https` and `mailto` URIs unless `externalSchemes` says otherwise, and never `command`,
  `data`, `file`, `javascript` or `vbscript`
- The host validates every call's shape, and shows messages and progress titles as plain text, without links
- `onDidDispose` ends what the page still shows, such as a progress, when its view or panel closes
- On a host swap pending calls reject, and a running progress cancels its task's token

### A page with its own shell

An extension that writes its pages' HTML itself, without `showPage`, answers the same calls with
`createWindowBridge` from `vscode-svelte/webview`:

```ts
const bridge = createWindowBridge({ webview, allow: { methods: ["env.openExternal"] } });
webview.onDidReceiveMessage((message: unknown) => {
  if (!bridge.receive(message)) {
    // The extension's own message
  }
});
view.onDidDispose(() => bridge.dispose());
```

VS Code hands a page its API once, so page code never calls `acquireVsCodeApi()`: `getWebviewApi()` from
`vscode-svelte/page` gives the one that `vscode-svelte/window` uses too, with `postMessage`, `getState` and
`setState`

## Components

`vscode-svelte/components` holds Svelte 5 controls after VS Code's
[webview guidelines](https://code.visualstudio.com/api/ux-guidelines/webviews): plain HTML elements, styled from the
`--vscode-*` theme variables, which work under the built page's strict policy. Other attributes pass to the element,
and a page bundles only what it imports

```svelte
<script lang="ts">
  import { Button, TextField } from "vscode-svelte/components";

  let name = $state("");
</script>

<TextField label="Name" bind:value={name} />
<Button disabled={!name}>Create</Button>
```

| Component          | Props besides the element's attributes                                         | Bindable                   |
| ------------------ | ------------------------------------------------------------------------------ | -------------------------- |
| `Button`           | `appearance` (`ButtonAppearance`), `children`                                  |                            |
| `Checkbox`         | `children`, the label                                                          | `checked`, `indeterminate` |
| `RadioGroup`       | `label`, `options` (`Option[]`)                                                | `value`                    |
| `SegmentedControl` | `label`, `options` (`Segment[]`), `onselect`                                   | `value`                    |
| `Select`           | `label`, `options`, `description`, `error`                                     | `value`                    |
| `TextField`        | `label`, `type` (`TextFieldType`), `description`, `error`                      | `value`                    |
| `TextArea`         | `label`, `hideLabel`, `autoGrow`, `description`, `error`, `rows`               | `value`, `element`         |
| `Menu`             | `label`, `trigger` and `children` snippets, `appearance`, `direction`, `align` | `open`                     |
| `MenuItem`         | `checked`, `keepOpen`, `children`; inside a `Menu`                             |                            |
| `Tabs`             | `label`, `tabs` (`TabItem[]`), `panel`, a snippet; no element attributes       | `selected`                 |
| `Table`            | `columns`, `rows`, `caption`, `hideCaption`; `heading` and `cell` snippets     |                            |
| `Link`             | `href`, `children`; takes the font of its text                                 |                            |
| `Badge`            | `children`                                                                     |                            |
| `Divider`          |                                                                                |                            |
| `ProgressBar`      | `label`, `value` (omit while unknown), `max`                                   |                            |
| `ProgressRing`     | `label`                                                                        |                            |

### Custom properties

Set these on the component or on any element around it

| Applies to         | Custom properties, each after `--vscode-svelte-`                                                                                                                       |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Every control      | `font-family`, `font-size`, `line-height`, `focus-offset`, `disabled-opacity`                                                                                          |
| `Button`           | `button-` + `background`, `foreground`, `hover-background`, `border-color`, `radius`, `padding`, `min-width`, `min-height`, `transition`; `disabled-foreground`        |
| `SegmentedControl` | `segmented-` + `border-color`, `radius`, `min-height`, `padding`, `hover-background`, `checked-background`, `checked-foreground`                                       |
| `Menu`             | `menu-` + `background`, `foreground`, `border-color`, `radius`, `min-width`, `max-width`, `max-height`, `hover-background`, `checked-background`, `checked-foreground` |
| `Table`            | `table-` + `width`, `cell-padding`, `heading-align`, `hover-background`                                                                                                |
| `Link`             | `link-foreground`, `link-active-foreground`                                                                                                                            |
| `Divider`          | `divider-` + `margin`, `color`, `width`                                                                                                                                |
| `ProgressRing`     | `progress-ring-` + `size`, `color`, `track`, `width`, `radius` (of a 16 unit view box), `dasharray` (of 100), `dashoffset`, `linecap`, `duration`                      |

Each `Button` carries its appearance as a class, and a menu, its button and its items carry `vscode-svelte-menu`,
`vscode-svelte-menu-trigger` and `vscode-svelte-menu-item`. An anchor of your own on a menu's button keeps the
menu's: `anchor-name: --yours, var(--vscode-svelte-menu-anchor)`

The [`ui-kit` example](examples/ui-kit/README.md) shows both

## PADE

`vscode-svelte/pade` finds the [PADE](https://github.com/avi12/pade) agent session that opened the workspace and types
text into it, through PADE's own client (`pade-ide-bridge`), the same one intellij-svelte uses

```ts
import { findPadeSession, PadeSendStatus } from "vscode-svelte/pade";

const session = await findPadeSession(); // the active editor's workspace folder, or the first one
const result = await session?.send("Explain the selected function");
if (result?.status === PadeSendStatus.FAILED) window.showWarningMessage(result.message);
```

## Host swaps

- On a restart an entrypoint's disposables are disposed and its new `activate` creates them again, except:

| On a host swap                                        | What happens                                                                        |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Webview views                                         | Kept: the new provider resolves each open one, and its page stays as it is          |
| Custom text editors                                   | Kept: the new provider resolves each open one on the same document                  |
| Custom editors with their own documents, never edited | Kept: the new provider opens the document again and resolves the open editor        |
| Custom documents that were edited                     | Kept as they are, with their unsaved changes and undo history, until closed         |
| Output channels                                       | Kept, with their logs; `dispose()` on one is ignored                                |
| Webview panels the extension opened                   | Closed; the new code opens them again                                               |
| Terminals                                             | Closed; the new code creates them again                                             |
| Test controllers                                      | Removed with their tests and results; the new code creates them again               |
| Comment controllers and threads                       | Removed; the new code creates them again                                            |
| Other registrations: commands, providers, status bar  | Disposed and registered again                                                       |
| Event listeners, the context's events included        | Disposed and subscribed again, also on objects without `dispose`, such as messaging |

- The options of a kept view or editor registration are the first one's; changing them takes a window reload
- A dependency in `node_modules` that calls `require("vscode")` gets the same live API; an ES module dependency's
  `import` of `vscode` is not covered
- A page calls `onHostSwap` from `vscode-svelte/page` to send its "ready" or state request again to the new host
- The theme stays live: VS Code pushes its theme variables into the page
- `install --extensions-dir <folder>` targets another set of installed extensions; the default is
  `~/.vscode/extensions`
- The installed extension's `main` names a `.cjs` file, which the loader replaces
- To go back, install the packaged `.vsix` again

`vscode-svelte.config.ts` in the extension folder is optional. It exports `config` (see `src/shared/config.ts`), every
key optional: `hostConfigFile`, a Vite config of the host modules; `pagesConfigFile`, the webviews' Vite config
(`vite.config.ts` when there is one); `rootAlias` (`true`); and `port` (5173), which each extension developed at the same time needs its own.
vscode-svelte sets the pages' Vite `root` to `entrypoints`

| From `vscode-svelte/webview`                                      | What it gives                                                                     |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `showPage({ webview, extensionUri, page, isMessage, onMessage })` | Shows a page in a webview and passes on the messages that `isMessage` accepts     |
| `pageHtml({ webview, extensionUri, page })`                       | The page's HTML: the development shell under the loader, the built page otherwise |
| `pageOptions(extensionUri)`                                       | The webview options: scripts on, the built pages as the only local resources      |
| `devPageHtml`, `devPagesOrigin()`                                 | The development shell alone, and the server it loads from                         |

| `build` writes        | From                                        | As                                                                  |
| --------------------- | ------------------------------------------- | ------------------------------------------------------------------- |
| The manifest's `main` | The host entrypoints, with `hostConfigFile` | One minified CommonJS file; every dependency bundled, `vscode` kept |
| `out/pages`           | Each `entrypoints/<page>/main.ts`           | `<page>.js` and, when it has styles, `<page>.css`; emptied first    |

- `<page>.css` gathers the page's styles with those of the modules it shares with other pages
- The built page runs under a strict policy: its script by a fresh nonce, images, fonts, media and `fetch` only from the extension,
  and styles from the extension or inline, which Svelte's `style:` directives and transitions write
- `vsce package --no-dependencies` then packages it; keep `out/pages` and `main` out of `.vscodeignore`

An extension without webviews has no `main.ts` page and needs no configuration

The host modules run and build on vscode-svelte's own Vite, whatever Vite the extension pins, with the `paths` of
the extension's `tsconfig.json` resolved too, and an extension without webviews needs no Vite; the pages run and build on the extension's own `vite`

`bun run check`, `bun run test` and `bun run lint` verify this framework
