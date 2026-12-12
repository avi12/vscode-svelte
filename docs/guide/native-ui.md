# Native UI from a page

## Native UI from a page

`vscode-svelte/window` calls VS Code's own UI from a page, under VS Code's names and with the signatures of
`@types/vscode`. Each call returns a promise

```ts
import { env, window } from "vscode-svelte/window";

const fruit = await window.showQuickPick(["Apple", "Banana"], { placeHolder: "Pick a fruit" });
await env.clipboard.writeText(fruit ?? "");
```

| Namespace  | Functions                                                                                                                                                                                              |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `window`   | `showQuickPick`, `showInputBox`, `showInformationMessage`, `showWarningMessage`, `showErrorMessage`, `showOpenDialog`, `showSaveDialog`, `withProgress`, `showWorkspaceFolderPick`, `activeColorTheme` |
| `env`      | `clipboard.readText`, `clipboard.writeText`, `openExternal`, `language`, `appName`, `uiKind`                                                                                                           |
| `commands` | `executeCommand`                                                                                                                                                                                       |

Unlike VS Code's: URIs are strings; a quick pick item takes `iconId`, a codicon's name, for `iconPath`; there is no
`validateInput`, `onDidSelectItem` or item button (the host has them: see `vscode-svelte/native`);
`ProgressLocation` and `QuickPickItemKind` come from the same module; `env.language`, `appName` and `uiKind` are
functions that resolve; `workspace.fs.writeFile` and `getConfiguration().update` need `writableFiles` and
`writableConfiguration` in the allowance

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
- On a host swap a call the new host cannot answer rejects, a running progress cancels its task's token, and
  subscriptions are made again
- Beyond UI, a page may read allowed settings and files and follow editor and theme changes: see
  [`API.md`](../../API.md#vscode-sveltewindow)

### The whole VS Code API, web parity and `chrome.*` in a page

Four opt-in imports, each called from the project's own entrypoints and components (`entrypoints/`, `components/`,
`utils/`, the `@/` alias), with no new config file:

| Import                                 | Gives a page                                                                                 |
| -------------------------------------- | -------------------------------------------------------------------------------------------- |
| `vscode-svelte/vscode`                 | `createApi()`: the `vscode` namespaces, typed, within `allow.api`                            |
| `vscode-svelte/components/api`         | rune stores over it (`activeTextEditor`, `diagnostics`, `configuration`, ...)                |
| `vscode-svelte/web/parity`             | the web APIs a webview blocks (clipboard, `window.open`, file pickers, relayed `fetch`, ...) |
| `vscode-svelte/chrome`, `/chrome/page` | `chrome.storage`, `alarms`, `i18n` and the rest over VS Code, for a host module and a page   |

```svelte
<!-- components/Editor.svelte -->
<script lang="ts">
  import { activeTextEditor } from "vscode-svelte/components/api";

  const editor = activeTextEditor();
</script>

{editor.current?.uri}
```

The host decides what is reachable: `allow.api` (namespaces, single members), `allow.fetchOrigins`, and the scoped lists
of `vscode-svelte/window`. Terminals, tasks, debugging, authentication and secrets are never reachable, and the web
APIs come first, then `chrome`, then the `vscode` member as is. Edits to a host module that uses the raw `vscode`
module swap with no reload: what it registers is disposed with its generation, so one listener and one command stay.
See [`API.md`](../../API.md#the-rest-of-the-vs-code-api-in-a-page-vscode-sveltevscode).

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
