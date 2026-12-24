# More kinds, native surfaces and lifecycle

### More kinds: language features and platform surfaces

Each is the VS Code function it is named after; what it makes is disposed with its context, so under `dev` a swap
disposes it and registers it anew. Nothing here needs a window reload

| Define function                                                                                                | VS Code function                                                                 | Contribution point or activation event                               |
| -------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `define<Feature>Provider({ selector, createProvider, extra })`, thirty-one of them (see below)                 | [`languages.register<Feature>Provider`][language]                                | `onLanguage:<id>` (generated for a contributed language)             |
| `defineWorkspaceSymbolProvider({ createProvider })`                                                            | `languages.registerWorkspaceSymbolProvider`                                      | None                                                                 |
| `defineTerminalLinkProvider({ createProvider })`                                                               | [`window.registerTerminalLinkProvider`][window-api]                              | None                                                                 |
| `defineFileDecorations({ createProvider })`                                                                    | [`window.registerFileDecorationProvider`][window-api]                            | None                                                                 |
| `defineDecorations({ options, onDecorationType })`                                                             | [`window.createTextEditorDecorationType`][window-api]                            | None                                                                 |
| `defineEditorPreviews({ selector, find, onDidChange })` ([below](./entrypoints.md#previews-inside-the-editor)) | A decoration type and a hover provider                                           | `onLanguage:<id>`                                                    |
| `defineCursors({ cursors })` ([below](./entrypoints.md#custom-cursors))                                        | A hover provider and a decoration type                                           | `onLanguage:<id>`                                                    |
| `defineSymbolDocs({ selector, symbols, resolvers })` ([below](./entrypoints.md#documentation-of-symbols))      | A hover provider, and the Svelte server's completion rows enriched               | `onLanguage:<id>`                                                    |
| `defineStatusBarItem({ id, name, alignment, priority, text, tooltip, command, onItem })`                       | [`window.createStatusBarItem`][window-api]                                       | None                                                                 |
| `defineTestController({ id, label, onController })`                                                            | [`tests.createTestController`][testing]                                          | None                                                                 |
| `defineSourceControl({ id, label, rootUri, onSourceControl })`                                                 | [`scm.createSourceControl`][scm]                                                 | None                                                                 |
| `defineCommentController({ id, label, onController })`                                                         | [`comments.createCommentController`][comments]                                   | `menus` for its comment actions                                      |
| `defineNotebookController({ id, notebookType, label, handler, onController })`                                 | [`notebooks.createNotebookController`][notebooks]                                | `notebooks`                                                          |
| `defineNotebookCellStatusBarItemProvider({ notebookType, createProvider })`                                    | `notebooks.registerNotebookCellStatusBarItemProvider`                            | `notebooks`                                                          |
| `defineDebugAdapterDescriptorFactory({ debugType, createFactory })`                                            | [`debug.registerDebugAdapterDescriptorFactory`][debug]                           | `debuggers` and `onDebug…` events                                    |
| `defineDebugConfigurationProvider({ debugType, createProvider, triggerKind })`                                 | `debug.registerDebugConfigurationProvider`                                       | `debuggers`, `onDebugInitialConfigurations`, `onDebugResolve:<type>` |
| `defineDebugAdapterTrackerFactory({ debugType, createFactory })`                                               | `debug.registerDebugAdapterTrackerFactory`                                       | `onDebugAdapterProtocolTracker:<type>`                               |
| `defineLanguageClient({ createClient })`                                                                       | [`LanguageClient.start` and `stop`][lsp] of `vscode-languageclient`              | `onLanguage:<id>`                                                    |
| `defineMcpServerDefinitionProvider({ id, createProvider })`                                                    | `lm.registerMcpServerDefinitionProvider`                                         | `mcpServerDefinitionProviders`                                       |
| `defineLanguageModelChatProvider({ vendor, createProvider })`                                                  | `lm.registerLanguageModelChatProvider`                                           | `languageModelChatProviders`                                         |
| `defineCustomTextEditorProvider`, `defineCustomReadonlyEditorProvider`                                         | [`window.registerCustomEditorProvider`][editors] for each of the three providers | `customEditors`                                                      |

The language features are `CompletionItem`, `InlineCompletionItem`, `CodeActions`, `CodeLens`, `Definition`,
`Declaration`, `Implementation`, `TypeDefinition`, `Reference`, `Hover`, `EvaluatableExpression`, `InlineValues`,
`DocumentHighlight`, `DocumentSymbol`, `Rename`, `DocumentSemanticTokens`, `DocumentRangeSemanticTokens`,
`DocumentFormattingEdit`, `DocumentRangeFormattingEdit`, `OnTypeFormattingEdit`, `SignatureHelp`, `DocumentLink`,
`Color`, `InlayHints`, `FoldingRange`, `SelectionRange`, `CallHierarchy`, `TypeHierarchy`, `LinkedEditingRange`,
`DocumentDropEdit` and `DocumentPasteEdit`, each as `define<Name>Provider`. `extra` holds what the function takes after
the provider: the trigger characters of completions, the legend of semantic tokens, the metadata of code actions. It
is required where VS Code requires it

```ts
import { defineCompletionItemProvider } from "vscode-svelte/entrypoints";

export default defineCompletionItemProvider({
  selector: "markdown",
  createProvider: () => ({ provideCompletionItems: () => [] }),
  extra: ["."]
});
```

The test and comment controllers and the notebook controllers are removed with their tests and results on a swap; the
new code creates them again (see [Host swaps](./host-swaps.md#host-swaps)). A language server (`defineLanguageClient`) starts in
`activate` and stops when the entrypoint is swapped out, so under `dev` an edit restarts it; `LanguageClient` is
anything with `start()` and `stop()`, and the server itself is yours to build and bundle

[comments]: https://code.visualstudio.com/api/references/vscode-api#comments
[debug]: https://code.visualstudio.com/api/extension-guides/debugger-extension
[lsp]: https://code.visualstudio.com/api/language-extensions/language-server-extension-guide

### Shortcuts, settings, views and menus from code

`defineCommand` takes `title`, `category`, `keybinding`, `icon` and `menus`, a tree or webview view provider takes its
`view`, `defineViewContainer` declares a container, and `defineSettings({ section, shape })` declares typed settings
with Zod schemas. `build` and `dev` write them into `package.json`; `API.md` has the details, and `examples/host-only`
uses them all

### What the manifest must hold

`package.json` stays a committed file. Entrypoints that declare an `editor` (custom editors) or a `notebook` write their
contribution into it, as do `onUri`, `onFileSystem`, `onWebviewPanel` and `onTerminalProfile` activation events.
`dev` swaps what it contributes in place. The framework reads it and says what is wrong, so a registration VS Code never
calls is found before it is run

| Where                 | What it checks                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `build`, `dev`        | Files the manifest names exist: `snippets`, `grammars`, `themes`, `iconThemes`, `productIconThemes`, walkthrough media (an error stops `build`); `browser` exists after the build                                                                                                                                                                                                                                                                                                                                                                            |
| `build`, `dev`        | `extensionKind` is `ui`, `workspace` or `web`; `enabledApiProposals` are proposal names (with an optional `@version`); `capabilities.untrustedWorkspaces` has a `description` unless it is `true`                                                                                                                                                                                                                                                                                                                                                            |
| While running (`dev`) | Each registration names a contribution (`views`, `customEditors`, `notebooks`, `taskDefinitions`, `terminal.profiles`, `authentication`, `languageModelTools`, `chatParticipants`, `debuggers`, …) and has the activation events VS Code does not generate (`onUri`, `onFileSystem:<scheme>`, `onNotebook:<type>`, `onTerminalProfile:<id>`, `onLanguageModelTool:<name>`, `onWebviewPanel:<viewType>`); the menus and keybindings of the extension's own commands name a command contributed or registered. Said once in the `vscode-svelte` output channel |

Snippets, grammars, themes, icon themes, product icon themes, walkthroughs, keybindings and menus are contributions:
`dev` swaps them, and the files they name, as described under [Contributions](./manifest.md#contributions)

### ES module extensions

`"main": "./out/extension.mjs"` makes `build` write the Node extension host's bundle as an ES module; a `.cjs` `main`
stays CommonJS. VS Code loads ES modules from 1.100, so set `engines.vscode` to `^1.100.0` or later

- Top-level `await` works in `dev` and in `build`, under a `.cjs` `main` too, and in servers, workers, renderers and
  Markdown preview scripts. Only a TypeScript server plugin refuses it, since tsserver takes a plugin at once. In a host
  or a script, modules that await run one after another, not side by side as in a browser: the start waits for all of
  them in turn, and one that waits for what a later import does never ends
- `import * as vscode from "vscode"` and `import vscode from "vscode"` work, in dependencies too
- `dev` runs the host modules as ES modules whatever `main` is, so changing between `.cjs` and `.mjs` of the same name
  needs no window reload
- The web extension host runs no ES modules: `browser` stays a CommonJS bundle, where top-level `await` works as well
- `import note from "./note.txt" with { type: "text" }` gives a file's text and `with { type: "json" }` its value,
  whatever the file is called; in a page, `with { type: "css" }` gives a `CSSStyleSheet`. Each is the default export,
  and the attributes must be written in the import
- `new URL("./file", import.meta.url)` finds the file after `build`, which puts it beside a Node bundle and inside a web
  one, as a `data:` address. A web extension host cannot `fetch` that address, nor the `file:` one of `dev --web`: there,
  import the file `with { type: "text" }` or `"json"`, which both read. The web bundle has no `import.meta.dirname`,
  `filename` or `resolve`: `build` stops and names the module, and `dev --web` throws the same message where one is read
- Every bundle runs in strict mode, as ES modules do. A CommonJS dependency that needs sloppy mode still runs in an
  extension host; in a Markdown preview script, which may not compile code, `build` warns of it
- A regular expression with `(?i:…)`, or with one group name in several alternatives, throws where it is used in a
  remote window of VS Code before 1.123, whose Node does not know it: `build` names each one while `engines.vscode`
  takes such a version. In the bundle of `browser`, `(?i:…)` throws in Safari before 26 as well, where vscode.dev may be
  open, and `build` names it whatever `engines.vscode` is

### Web extensions, remote and proposed APIs

- `"browser": "./out/web.cjs"` makes `build` write a second bundle for the web extension host (vscode.dev, github.dev,
  Codespaces in the browser): a client build of the same entrypoints, as a CommonJS library that keeps `activate`
  and `deactivate`, with `vscode` left external and `process.env.NODE_ENV` settled. The code must run in a web worker: no
  Node builtins (`build` stops at an import of one and names the module), files through `workspace.fs`, network by
  `fetch`. `vscode-svelte dev --web` develops it with hot swapping; `API.md`, "Web extensions", says what it cannot do.
  [Web extensions guide](https://code.visualstudio.com/api/extension-guides/web-extensions)
- An entrypoint for one of the two hosts is `<name>.node.ts` (desktop and remote) or `<name>.web.ts`, or
  `<name>/index.node.ts` and `<name>/index.web.ts`; one of each may share a name. `build`, `dev` and `dev --web` leave
  it out of the other host, and renaming it hot swaps. Contributions are one manifest for both: what only one host
  registers still shows in the other, unless a `when` clause such as `!isWeb` hides it
- `"extensionKind": ["workspace", "ui"]` says where the extension host runs, and `capabilities.virtualWorkspaces` and
  `capabilities.untrustedWorkspaces` what the extension does in a virtual or restricted workspace; the framework
  validates their shape. `dev --extensions-dir <folder>` points at a remote's extensions folder, such as
  `~/.vscode-server/extensions` in a WSL or SSH host, where the extension host runs the loader the same way
- `"enabledApiProposals": ["name"]` opts in to a proposed API. VS Code Insiders runs it with
  `--enable-proposed-api <publisher.name>` or the `enable-proposed-api` array of `argv.json`; the Marketplace refuses to
  publish the extension. `build` and `dev` warn about it. [Proposed API guide](https://code.visualstudio.com/api/advanced-topics/using-proposed-api)

## Web extensions (vscode.dev)

Set `"browser"` in `package.json` and the same extension runs on vscode.dev, github.dev and Codespaces in the browser. `build`
writes a second bundle for the web worker extension host; `vscode-svelte dev --web` hot swaps it as the desktop one.

- **No Node there.** Builtins other than `events` and `path` fail the build, naming the importing file. Use
  `vscode.workspace.fs`, `fetch` or a browser package
- **Split what needs Node.** Put it in `<name>.node.ts`; the web bundle never holds that file or what only it imports.
  Give the web host a `<name>.web.ts` fallback, so the feature degrades instead of vanishing
- **Native packages.** `build` warns when `browser` is set and the Node bundle ships platform-specific packages: a worker
  cannot load native files, so keep them behind `.node.ts`
- **Say what works in a virtual workspace.** `check` warns when `browser` is set without
  `capabilities.virtualWorkspaces` (`true`, `false`, or `{ "supported": "limited", "description": "..." }`). Add
  `capabilities.untrustedWorkspaces` too when the extension must not run in a restricted workspace
- **Proved by a test.** The build tests load the built `browser` bundle in a realm with no `process` and no Node builtins,
  call `activate`, and check that a `.node.ts`-only dependency is absent from it

## Native surfaces from the host

`vscode-svelte/native` makes VS Code's own surfaces from plain data, for what a webview should not draw. It runs in the
extension host, where each call opens the real quick pick, input box, notification or tree

| Function                                            | Surface                                                                                                                           |
| --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `pickValue`, `pickValues({ items, onButton, … })`   | A quick pick with a codicon and buttons on each row, separators, several choices, and `onButton` that may replace the items       |
| `askText({ validate, step, … })`                    | An input box that validates as the user types, even asynchronously, with an error, warning or info message and a step counter     |
| `notify({ severity, message, actions, modal })`     | A notification whose answer is the `value` of the action pressed                                                                  |
| `runWithProgress({ title, place, task })`           | Progress in a notification, the status bar, a source control view or a view of yours, reporting a percentage                      |
| `showStatus({ item, view })`                        | What a status bar item shows: a codicon, text, a Markdown tooltip, a warning or error colour, a command                           |
| `markdownTooltip({ markdown, commands })`           | Markdown for tooltips and hovers, with codicons, no raw HTML and `command:` links only for the commands named                     |
| `createThreadView({ id, title, actions, replies })` | A comment thread in the editor that follows state: header, Markdown comments, title and reply-box buttons                         |
| `createDataTree({ roots, childrenOf, describe })`   | The data provider of a tree view from plain nodes: icon and its color, checkbox, tooltip, context value, command; `refresh(node)` |

A page asks the host for the same through `vscode-svelte/window`; its `showQuickPick` items take an `iconId` (a codicon)
too. Buttons on quick pick rows need a host to stay open, so they are not in `window`

```ts
import { defineCommand } from "vscode-svelte/entrypoints";
import { pickValue } from "vscode-svelte/native";

export default defineCommand({
  id: "demo.pick",
  run: () =>
    pickValue({
      items: [{ value: 1, label: "Main", iconId: "git-branch", buttons: [{ iconId: "trash", tooltip: "Delete" }] }],
      onButton: ({ item }, controls) => controls.setItems([])
    })
});
```

### Comment threads

`createThreadView` is the editor's own place for text, buttons and a reply box between lines of code. `show(state)`
creates the thread below `range`, moves it when the place changes and rewrites only the comments that differ; `hide()`
removes it. Its buttons are commands: contribute them in `package.json` and place them in the `comments/commentThread/title`,
`comments/comment/title` or `comments/commentThread/context` (reply box) menus, with `commentController == <id>` and the
thread's `contextValue` (the `commentThread` key) in `when`, and hide them from the `commandPalette`. The view registers
the commands of `actions` and `replies`; a reply handler gets the trimmed text. Under `dev` the thread stays through a hot
swap, answered by the new handlers; a changed `input` makes the thread anew, so its reply box shows the new text

```ts
const view = createThreadView({
  id: "demo.notes",
  title: "Notes",
  actions: { "demo.next": () => next() },
  replies: { "demo.ask": text => ask(text) }
});
view.show({ uri, range, label: "Step 1 of 3", comments: [{ author: "Demo", markdown: "**Hi**" }] });
```

### Lifecycle

- VS Code generates `onCommand`, `onLanguage`, `onView`, `onCustomEditor` and `onAuthenticationRequest`
  [activation events][activation] from the contributions, and some entrypoints declare theirs (see
  [What the manifest must hold](#what-the-manifest-must-hold)); the rest are hand-written in `package.json`. Any of them
  activates the extension, and with it every entrypoint
- Entrypoints have no order among them, so none may rely on another having activated. One that throws is logged and
  does not stop the others
- An entrypoint's `context.subscriptions` is disposed after its `deactivate`. Under the loader it is its own array; in
  the built extension it is VS Code's, which disposes it on shutdown
- What `activate` returns is the extension's [`exports`][extensions-api]; see [Public API](./manifest.md#public-api)
- What an entrypoint registers later, in a callback it passed to VS Code or in a module only it imports, is its own.
  A registration made from a provider method in a module several entrypoints share belongs to the nearest caller only
  one of them imports, and otherwise lasts until the extension stops
- What VS Code keeps for the whole extension, such as `context.environmentVariableCollection` or stored state, is not
  undone on a restart
