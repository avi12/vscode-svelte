# vscode-svelte for coding agents

How to write an extension on this framework. the [guides](docs/guide/getting-started.md) in `docs/guide` explain behavior in full, and every folder
under [`examples/`](examples/README.md) is a working extension

## Commands

| Where               | Command                                                          | What it does                                                   |
| ------------------- | ---------------------------------------------------------------- | -------------------------------------------------------------- |
| Repository root     | `bun run dev <example or folder>`                                | Builds, installs once if needed, then serves; stop with Ctrl+C |
| An extension folder | `bun run package`, then `install:dev`                            | Packages the `.vsix`; points the installed copy at the sources |
| An extension folder | `bun run dev`                                                    | Builds the Rust programs, then runs `vscode-dev`               |
| An extension folder | `bun run build`                                                  | Writes `out/` for packaging                                    |
| An example folder   | `bun run check`                                                  | `tsc`, and `svelte-check` where there are pages                |
| Repository root     | `bun run check`, `test`, `lint`                                  | The framework's gates; also `bun run fallow`                   |
| `tooling/`          | `cargo clippy --all-targets -- -D warnings`, `cargo fmt --check` | The native server's gates                                      |

`--extensions-dir <folder>` targets another set of installed extensions. `build`, `dev` and `install` all need Rust:
see [The native programs](#the-native-programs)

## Layout

```text
my-extension/
  package.json              manifest; "main": "./out/extension.cjs"
  tsconfig.json             "target": "ESNext", "paths": { "@/*": ["./*"] }
  entrypoints/
    <name>.ts               host entrypoint
    <name>/index.ts         host entrypoint, as a folder
    <name>/main.ts          webview page <name>, mounts into #app
    <name>/App.svelte
  components/  utils/       shared code
  assets/                   imported files and manifest icons
  public/                   served and built as they are
  vite.config.ts            pages only: plugins: [svelte(), latestSyntax()]
  vscode-svelte.config.ts   optional
```

A file with a further dot (`x.test.ts`) is no entrypoint. Two entrypoints may not share a name

## Configuration

```ts
import { defineConfig } from "vscode-svelte/config";

export default defineConfig({
  dev: { server: { port: 5174 } }
});
```

Keys, all optional: `dev.server.port` (5173, up to 65535), `vite.pages`, `vite.host`, `rootAlias` (`true`),
`shippedDependencies` (`[]`), `remote` (off), `lazyActivation` (`false`: `dev` activates by the extension's events, as
the published one does, rather than in every window), `polyfills` (`true`: `dev` and `build` add what
JavaScript an older VS Code lacks, see [The latest JavaScript](#the-latest-javascript-vscode-sveltees)); an unknown key is an error. The default export is the config: `export default defineConfig({ ... })`

### Remote access to the dev servers

The webviews' server (`vscode-web`) listens on the loopback only. `remote: { bind?, token? }` opens it to other
machines: it listens on `bind` (default `0.0.0.0`) and answers 401 to every request without the token, the pages, modules,
event stream and reports included. The token is `token` (letters, digits, `-._~`) or a random one, printed once on stderr.
Send it as `?token=`, `Authorization: Bearer` or `X-Web-Hot-Token`; the first answer sets an HttpOnly, SameSite=Strict
cookie, so open the page once as `http://host:port/<page>.html?token=...` and its modules, event stream and reports follow
without a reload. The compare is constant-time. The token travels in clear over HTTP: put TLS in front (a reverse proxy
or tunnel) off a trusted network. A proxy must strip its base path before forwarding; the server has no base of its own.
Changing `remote` restarts that server; open pages reconnect without reloading. The host server (`vscode-hot`) and the
relay talk over pipes only and listen on no port.

### What `build` leaves to `vite.host`

- Minifying is the default; `build: { minify: false }` there keeps the class and function names some libraries read
  (server and worker bundles too)
- `build: { sourcemap: true }` writes each bundle's `.map` beside it; ship it for readable stack traces from users
- VS Code's `vscode:uninstall` hook runs a plain Node script: write `entrypoints/<name>.server.ts` and set
  `"scripts": { "vscode:uninstall": "node ./out/servers/<name>.cjs" }`

### What `build` sets for the pages

The pages' own Vite config (`vite.pages`) wins over each of these:

- `build.target` and `build.cssTarget`: the Chromium of the oldest VS Code that `engines.vscode` allows
- `build.cssMinify: false`: a page loads its CSS from the disk, and Vite's minifier drops, reorders or refuses valid CSS
  (`light-dark()`, `:dir()`, `transition-behavior`, a relative `@scope`). An error of a minifier you turn on names the
  stylesheet
- `build.assetsInlineLimit: 0`: every file ships, as the page's policy refuses to `fetch` a `data:` URL
- `worker.format: "es"`: a worker is a module, see [Graphics](#graphics-vscode-sveltepage)

`import "./polyfill.ts"` of a file of your own stays in the bundle even with `"sideEffects": false` in `package.json`.

### Dependencies that need their own files

`build` (and so `test` and `publish`) bundles every dependency of the host, server and worker bundles, except one that
cannot work inside a bundle. That one stays a `require`, and is copied with what it depends on into a `node_modules`
beside the bundle (`out/node_modules` for `out/extension.cjs`, `out/servers` and `out/workers`).

- Found by itself: a package holding a `.node`, `.wasm`, `binding.gyp` or `prebuilds/`, or with an installed optional
  dependency that declares `os` or `cpu`
- Name the rest in `shippedDependencies`, such as one that reads a template through `__dirname`:
  `defineConfig({ shippedDependencies: ["some-package"] })`
- Keep that `node_modules` out of the reach of `.vscodeignore`, as the rest of `out/`. A build only changes one it wrote,
  so the bundle needs a folder of its own, not the extension folder
- Only the installed platform's binaries are there. The build warns; package and publish once per platform, on or for
  it: `vsce package --target win32-x64`, `vscode-svelte submit -- --target win32-x64`. Nothing checks that the target
  matches what is installed
- A shipped package is required when the bundle loads, so one that fails to load stops the whole extension
- A renderer or preview script takes a package's files by URL: `import { folder } from "some-package?folder"` copies the
  package (without its `node_modules`) beside the bundle and answers the URL of that folder, ending in `/`, in `build`
  and `dev`; for its type, declare `declare module "*?folder" { export const folder: string; }` in a `.d.ts` of yours. An edit inside the package is
  copied at the next build of the script. VS Code's Markdown preview allows no `fetch` under its default security
  level: images, fonts and scripts load there, requests do not
- Not covered: a web extension (`browser`); addons built for Node's ABI rather than Node-API, which VS Code's Electron refuses; files of the extension's own sources
  (use `public/`). While `dev` runs, server and worker bundles require such a package from where it is installed

Also, for tooling: `devConfigSchema` (the Zod schema), the type `DevConfig`, `CONFIG_FILE` (the file's name),
`ConfiguredExtension` (`{ root, config }`), and from it `pagesConfigFile` and `hostConfigFile` (functions; absolute path or `false`)
and `pagesOrigin(config)`

## Host entrypoints (`vscode-svelte/entrypoints`)

Each entrypoint file has one default export made by one of these

```ts
import { window } from "vscode";
import { defineCommand } from "vscode-svelte/entrypoints";

export default defineCommand({
  id: "myExtension.greet",
  run: () => window.showInformationMessage("Hello")
});
```

| Function                            | Argument                                                   |
| ----------------------------------- | ---------------------------------------------------------- |
| `defineBackground`                  | `{ main(context), onStop?() }`                             |
| `defineCommand`                     | `{ id, run, shortcut?, thisArg?, title?, … }`              |
| `defineWebviewViewProvider`         | `{ viewId, createProvider(context), options?, view? }`     |
| `defineCustomEditorProvider`        | `{ viewType, createProvider(context), options?, editor? }` |
| `defineTreeView`                    | `{ viewId, createProvider, options?, onTreeView?, view? }` |
| `defineWebviewPanelSerializer`      | `{ viewType, createSerializer }`                           |
| `defineUriHandler`                  | `{ createHandler }`                                        |
| `defineTextDocumentContentProvider` | `{ scheme, createProvider }`                               |
| `defineFileSystemProvider`          | `{ scheme, createProvider, options? }`                     |
| `defineNotebookSerializer`          | `{ notebookType, createSerializer, options?, notebook? }`  |
| `defineTaskProvider`                | `{ type, createProvider }`                                 |
| `defineTerminalProfileProvider`     | `{ id, createProvider }`                                   |
| `defineAuthenticationProvider`      | `{ id, label, createProvider, options? }`                  |
| `defineLanguageModelTool`           | `{ name, createTool }`                                     |
| `defineChatParticipant`             | `{ id, createHandler, onParticipant? }`                    |

Each `create…` function gets the `context` and answers what the VS Code function takes; the contribution it
names is hand-written in `package.json` unless it is declared in code (below), and `dev` says which one is missing (see
[The manifest](#the-manifest))

What `defineBackground`'s `main` returns is the extension's `exports`, as it is when only one entrypoint returns a
value; several must each return a plain object, and a key two of them export is an error. In `dev` other extensions get a
stand-in that forwards to the newest version (a stored method keeps the old code). A change to a primitive, or between a
function and an object, needs no reload: their next read of `exports` gets it, while a stored object silently loses its
methods. A markdown preview plugin is
`main: () => ({ extendMarkdownIt: md => md.use(plugin) })` with `"markdown.markdownItPlugins": true` contributed;
`dev` swaps it, also when the contribution is added or removed, and refreshes the previews.

`<name>.node.ts` and `<name>.web.ts` (or `<name>/index.node.ts`, `index.web.ts`) run only in the desktop or remote
extension host, or only in the web one; one of each may share a name. `build` and `dev` leave it out of the other host.

### Shortcuts, settings, views and menus

Declare these in code, and `build` and `dev` write them into `package.json`.

```ts
// entrypoints/greet.ts
export default defineCommand({
  id: "sample.greet",
  title: "Greet",
  category: "Sample",
  shortcut: "Ctrl+Alt+G",
  icon: "$(refresh)",
  menus: { "view/title": { when: "view == sample.tree", group: "navigation" } },
  run: () => {}
});

// entrypoints/container.ts
export default defineViewContainer({ id: "sample", title: "Sample", icon: "$(beaker)", location: "activitybar" });

// entrypoints/tree.ts
export default defineTreeView({
  viewId: "sample.tree",
  view: { name: "Tree", container: "sample" },
  createProvider
});

// entrypoints/settings.ts
export default defineSettings({
  section: "sample",
  shape: {
    name: z.string().default("you").describe("Who to greet")
  }
});
```

- `title` writes `contributes.commands`; `keybinding` (a key, or `{ key, mac?, linux?, win?, when? }`, the type
  `Keybinding`) writes `contributes.keybindings`
- `icon` (a path or `$(codicon)`, or `{ light, dark }`) joins the command's entry; `menus` writes
  `contributes.menus`: by menu id (`Menu`: `commandPalette`, `view/title`, `view/item/context`, `editor/title`,
  `editor/context`, `explorer/context`, …) a `{ when?, group? }` or a list of them
- `view` on `defineTreeView` and `defineWebviewViewProvider` (`{ name, container, icon?, when?,
  contextualTitle?, visibility? }`, the type `View`) writes `contributes.views[container]`, a webview view with
  `type: "webview"`. VS Code's own containers (`BuiltInViewContainer`: `explorer`, `scm`, `debug`, `test`, `remote`)
  need no declaration; `defineViewContainer({ id, title, icon, location })` (`ViewContainerLocation`: `activitybar`,
  `panel`, `secondarySidebar`) writes `contributes.viewsContainers` and registers nothing
- `editor` on the three custom editor functions and `notebook` on `defineNotebookSerializer` (`{ displayName,
  selector: [{ filenamePattern }], priority? }`, the type `EditorContribution`; `EditorPriority`: `default`, `option`)
  write `contributes.customEditors` and `contributes.notebooks`
- A webview panel serializer, URI handler, file system provider and terminal profile provider write their
  `activationEvents` (`onWebviewPanel:<viewType>`, `onUri`, `onFileSystem:<scheme>`, `onTerminalProfile:<id>`)
- Types: `CommandIcon`, `Menus`, `MenuPlacement`, `View`, `ViewContainer`, `ViewContainerId`, `ViewVisibility`
- `defineSettings({ section, shape })` writes `contributes.configuration`; each Zod schema needs a default. Read with
  `settings.read(workspace.getConfiguration(settings.section))`: a refused value reads as the default
- Types: `SettingsEntrypoint`, `SettingsShape`, `ConfigurationReader`
- Hand-written contributions stay; the key `vscodeSvelte` records what was written, so a removed declaration leaves.
  A command, view, container or menu entry declared twice stops the build
  An entrypoint that throws while loading keeps `package.json` as it was

More kinds, each the VS Code function it is named after (arguments as in the table of [More kinds](docs/guide/extension-kinds.md)):

| Functions                                                                                                          | Argument                                                                                                                               |
| ------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------- |
| `defineHoverProvider`, `defineCompletionItemProvider`, `defineCodeActionsProvider`, … 31 `define<Feature>Provider` | `{ selector, createProvider(context), extra? }`                                                                                        |
| `defineWorkspaceSymbolProvider`                                                                                    | `{ createProvider }`                                                                                                                   |
| `defineTerminalLinkProvider`, `defineFileDecorations`                                                              | `{ createProvider }`                                                                                                                   |
| `defineDecorations`, `defineStatusBarItem`                                                                         | `{ options, onDecorationType }`, `{ id, name, text, …, onItem? }`                                                                      |
| `defineEditorPreviews`                                                                                             | `{ selector, types?, setup?(context), find(document, { context, editors, state }), onDidChange?, hasHover?, isEnabled?, onPreviews? }` |
| `defineSurround`                                                                                                   | `{ selector?, components(document, { context, range }), insertImport? }`                                                               |
| `defineCssProperties`                                                                                              | `{ selector?, properties, hasValueHints? }`                                                                                            |
| `defineSvelteCompletions`                                                                                          | `SvelteHook`: `{ matches?, provide?, resolve?, hover? }`                                                                               |
| `defineCursors`                                                                                                    | `{ selector?, cursors, when?, isEnabled?, onCursors? }`                                                                                |
| `defineSymbolDocs`                                                                                                 | `{ selector, symbols?, resolvers?, when?, complete?, enrichSvelte?, onDocs? }`                                                         |
| `defineTestController`, `defineCommentController`, `defineSourceControl`                                           | `{ id, label, on<Controller>? }` (`rootUri?` for scm)                                                                                  |
| `defineNotebookController`, `defineNotebookCellStatusBarItemProvider`                                              | `{ id, notebookType, label, handler?, onController? }`, `{ notebookType, createProvider }`                                             |
| `defineDebugAdapterDescriptorFactory`, `defineDebugConfigurationProvider`, `defineDebugAdapterTrackerFactory`      | `{ debugType, createFactory \| createProvider, triggerKind? }`                                                                         |
| `defineLanguageClient`                                                                                             | `{ createClient(context) }`: anything with `start()` and `stop()`                                                                      |
| `defineMcpServerDefinitionProvider`, `defineLanguageModelChatProvider`                                             | `{ id \| vendor, createProvider }`                                                                                                     |
| `defineCustomTextEditorProvider`, `defineCustomReadonlyEditorProvider`                                             | `{ viewType, createProvider, options?, editor? }`                                                                                      |

The 31 language features, each `define<name>`, for the `languages.register<name>` of the same name:

`defineCompletionItemProvider`, `defineInlineCompletionItemProvider`, `defineCodeActionsProvider`,
`defineCodeLensProvider`, `defineDefinitionProvider`, `defineDeclarationProvider`, `defineImplementationProvider`,
`defineTypeDefinitionProvider`, `defineReferenceProvider`, `defineHoverProvider`,
`defineEvaluatableExpressionProvider`, `defineInlineValuesProvider`, `defineDocumentHighlightProvider`,
`defineDocumentSymbolProvider`, `defineRenameProvider`, `defineDocumentSemanticTokensProvider`,
`defineDocumentRangeSemanticTokensProvider`, `defineDocumentFormattingEditProvider`,
`defineDocumentRangeFormattingEditProvider`, `defineOnTypeFormattingEditProvider`, `defineSignatureHelpProvider`,
`defineDocumentLinkProvider`, `defineColorProvider`, `defineInlayHintsProvider`, `defineFoldingRangeProvider`,
`defineSelectionRangeProvider`, `defineCallHierarchyProvider`, `defineTypeHierarchyProvider`,
`defineLinkedEditingRangeProvider`, `defineDocumentDropEditProvider`, `defineDocumentPasteEditProvider`

`extra` holds what that function takes after the selector and provider. `LANGUAGE_FEATURES` lists the registrar names,
`LanguageFeatureName` is one of them; `LanguageFeatureRegistration<Name>` and `WorkspaceSymbolRegistration` are the
arguments, `LanguageFeatureEntrypoint` the result

Window, workspace and listener kinds

| Function                     | Argument                                                                                         |
| ---------------------------- | ------------------------------------------------------------------------------------------------ |
| `defineTextEditorCommand`    | `{ command, callback, thisArg? }`                                                                |
| `defineQuickPick`            | `{ command, onQuickPick(quickPick, context, ...args) }`                                          |
| `defineInputBox`             | `{ command, onInputBox(inputBox, context, ...args) }`                                            |
| `defineTerminal`             | `{ command, createOptions?(context, ...args), onTerminal?(terminal, context, ...args) }`         |
| `defineOutputChannel`        | `{ name, languageId?, onChannel(channel, context) }`                                             |
| `defineLogOutputChannel`     | `{ name, onChannel(channel, context) }`                                                          |
| `defineLanguageStatusItem`   | `{ id, selector, name?, text?, detail?, severity?, command?, busy?, onItem? }`                   |
| `defineEventListener`        | `{ getEvent(context), listener(value, context) }`                                                |
| `defineFileSystemWatcher`    | `{ globPattern, ignore<Create/Change/Delete>Events?, onDid<Create/Change/Delete>?, onWatcher? }` |
| `defineDiagnosticCollection` | `{ name?, onCollection(collection, context) }`                                                   |
| `defineTelemetryLogger`      | `{ createSender(context), options?, onLogger(logger, context) }`                                 |
| `defineRendererMessaging`    | `{ rendererId, onDidReceiveMessage?(event, messaging, context), onMessaging? }`                  |

Quick picks, input boxes and terminals open only when their command runs. A box is set up, then shown, and disposed once
hidden. A box open during a hot swap stays open: the old version's listeners are removed, its properties start over, and
the new version's command sets the same box up, keeping what you typed and the rows you were on. The `box` you get while
developing is a stand-in for VS Code's, so code of the old version still running changes nothing in it. A terminal is reused until it is closed. What a hot swap keeps of each is in [Host swaps](docs/guide/host-swaps.md)

A hot swap closes a kept terminal's old `pty` and opens the new one, unless both are a `HandoffPseudoterminal`
(`{ handoffVersion, handoff(), adopt(state, dimensions) }` on top of `Pseudoterminal`) of one version: then the running
process moves to the new code

An edited custom document moves with its unsaved changes and undo history when both editable providers are a
`HandoffCustomEditorProvider<Document, State, Edit>` (`{ handoffVersion, handoff(document), adopt(uri, state, token),
undoEdit(document, edit), redoEdit(document, edit) }` on top of `CustomEditorProvider`) of one version and every edit
the document fired was a `HandoffEditEvent` (it has `edit`). Otherwise the new provider opens its backup
(`backupCustomDocument`); differing handoff versions keep the old code until the document is closed

A command waiting on a question (`showQuickPick`, `showInputBox`, a message or dialog) runs again with the earlier
answers, and a test run in progress is run again by the new handler, so both should be safe to repeat

```ts
import { workspace } from "vscode";
import { defineEventListener } from "vscode-svelte/entrypoints";

export default defineEventListener({
  getEvent: () => workspace.onDidSaveTextDocument,
  listener: document => console.log(document.uri.fsPath)
});
```

Their argument types are `TextEditorCommandRegistration`, `QuickPickRegistration`, `InputBoxRegistration`,
`TerminalRegistration`, `OutputChannelRegistration`, `LogOutputChannelRegistration`, `LanguageStatusItemRegistration`,
`EventListenerRegistration`, `FileSystemWatcherRegistration`, `DiagnosticCollectionRegistration`,
`TelemetryLoggerRegistration` and `RendererMessagingRegistration`; `UiEntrypoint` and `ListenerEntrypoint` are the
results

Argument types of the other functions in the two tables above:

`TerminalLinkRegistration`, `FileDecorationRegistration`, `DebugAdapterDescriptorRegistration`,
`DebugConfigurationRegistration`, `DebugAdapterTrackerRegistration`, `NotebookCellStatusBarRegistration`,
`NotebookControllerRegistration`, `TestControllerRegistration`, `SourceControlRegistration`,
`CommentControllerRegistration`, `StatusBarItemRegistration`, `DecorationTypeRegistration`,
`EditorPreview`, `EditorPreviewsRegistration`, `EditorPreviewsController`, `EditorPreviewsFind`, `PreviewPlacement`,
`CursorsRegistration`, `CursorDefinition`, `CursorHotspot`,
`SurroundRegistration`, `SurroundComponent`, `SurroundFind`, `SurroundImport`, `SurroundInsert`,
`SymbolDocsRegistration`, `SymbolDocsController`, `SymbolDoc`, `SymbolValueDoc`, `SymbolContext`, `SymbolQuery`,
`SymbolDocResolver`, `SymbolKind` (a value and a type),
`LanguageClientRegistration`, `McpServerDefinitionRegistration`, `LanguageModelChatRegistration`,
`TreeDataRegistration`, `WebviewPanelSerializerRegistration`, `UriHandlerRegistration`,
`TextDocumentContentRegistration`, `FileSystemRegistration`, `NotebookSerializerRegistration`,
`TaskProviderRegistration`, `TerminalProfileRegistration`, `AuthenticationRegistration`,
`LanguageModelToolRegistration`, `ChatParticipantRegistration`

`LanguageClientLike` is what `createClient` returns; `PlatformEntrypoint` and `RegistrationEntrypoint` are the results

### Previews inside the editor

`defineEditorPreviews` (`setup(context)` runs once and its result is `state` of every `find`; a `renderOptions` `before` or `after` merges into the attachment the shorthands make) draws in the editors of the documents `selector` matches, asks `find` again after an edit and
when the settings or the color theme change, and answers the hover of each preview. A hot swap disposes and redraws it

| Registration field | Type                                                                  | Default           |
| ------------------ | --------------------------------------------------------------------- | ----------------- |
| `selector`         | `DocumentSelector`                                                    | required          |
| `types`            | `Record<string, DecorationRenderOptions>`                             | `{ default: {} }` |
| `find`             | `(document, { context, editors }) => EditorPreview[] \| Promise<...>` | required          |
| `onDidChange`      | `Event<unknown>`: a redraw for a reason of the extension's own        | none              |
| `hasHover`         | `boolean`                                                             | `true`            |
| `isEnabled`        | `boolean`: whether it starts drawing                                  | `true`            |
| `onPreviews`       | `(controller, context) => void`                                       | none              |

| `EditorPreview` field | Type                                                       | Meaning                                     |
| --------------------- | ---------------------------------------------------------- | ------------------------------------------- |
| `range`               | `Range`                                                    | The text it belongs to; the hover covers it |
| `type`                | `string`                                                   | A key of `types`; `"default"` if not given  |
| `placement`           | `PreviewPlacement`: `"before"`, `"after"`, `"range"`       | Where it is drawn; `"before"` if not given  |
| `image`               | `Uri`                                                      | An icon file or a `data:` URI               |
| `color`               | `string`                                                   | A CSS color, drawn as a square              |
| `text`, `fontFamily`  | `string`                                                   | Characters, in an installed font            |
| `hover`               | `string \| MarkdownString \| (string \| MarkdownString)[]` | Shown when the pointer rests on `range`     |
| `renderOptions`       | `DecorationInstanceRenderOptions`                          | Merged over what the shorthands make        |
| `dependsOn`           | `readonly Uri[]`                                           | Other files the preview was made of         |

`EditorPreviewsController`: `enabled` (off clears every editor and stops drawing), `refresh(document?)`,
`clear(document?)`, `previewsOf(document)` (a promise of what `find` answers now) and `types` (the decoration types by
name, for an `editor.setDecorations` of one's own)

- The files a preview shows are watched while an editor shows its document: its `image` and every file of `dependsOn` (a video a frame was cut from). An edit, a new file or a deletion draws the document again, after a 100 ms quiet; a file still empty keeps the picture as it was. One watcher serves a folder, and it ends with the last editor that needed it. A file image is asked for with its modified time in the query, so an edit is not served from the cache. VS Code has no video thumbnail here: a frame is made by the extension and named in `dependsOn`

```ts
import { commands } from "vscode";
import { defineEditorPreviews } from "vscode-svelte/entrypoints";

export default defineEditorPreviews({
  selector: "typescript",
  types: { todo: { isWholeLine: true, backgroundColor: "#ffaa0022", overviewRulerColor: "#ffaa00" } },
  find: document => todosOf(document).map(range => ({ range, type: "todo", placement: "range", hover: "To do" })),
  onPreviews: (previews, { subscriptions }) =>
    subscriptions.push(commands.registerCommand("todos.toggle", () => (previews.enabled = !previews.enabled)))
});
```

### Custom cursors

`defineCursors` previews `cursor: url(file.cur) x y, fallback` in `.css`, `.scss`, `.less`, a `<style>` block and a
`style=` attribute (the stylesheet and markup languages, or the `selector`). The hover shows the image at its real size
(`.cur`, `.png`, `.svg`, `.ico`; an `.ani` shows its frame size and no picture) with the hotspot marked and the fallback
keyword drawn; a small copy of the image sits before the value. The hotspot is the one the CSS gives, else the `.cur`
file's own. `cursors` adds names: `cursor: grab-brush` previews like a `url()`. VS Code's CSS server already completes
the paths inside `url()`, so the entrypoint adds no completion

| Registration field | Type                                            | Default                               |
| ------------------ | ----------------------------------------------- | ------------------------------------- |
| `selector`         | `DocumentSelector`                              | css, scss, less, svelte, html and vue |
| `cursors`          | `Record<string, { image, hotspot?: { x, y } }>` | required; may be `{}`                 |
| `when`             | `(document) => boolean \| Promise<boolean>`     | every matching document               |
| `isEnabled`        | `boolean`                                       | `true`                                |
| `onCursors`        | `(context) => void`                             | none                                  |

`image` is a path from the extension's folder, or an absolute one

```ts
import { defineCursors } from "vscode-svelte/entrypoints";

export default defineCursors({
  cursors: { "grab-brush": { image: "media/brush.cur", hotspot: { x: 2, y: 30 } } }
});
```

### Surround with a component

`defineSurround` adds "Surround with <Name>" to the lightbulb and the Refactor menu (a code action of kind
`refactor.rewrite.surround`) for a non-empty selection. The extension names the components valid at the selection, the
ones completion of `<` offers; the framework builds `<Name attributes>selection</Name>`. A single-line selection stays
inline; a multi-line one gets the tags on their own lines at its indent, with the content one level deeper

| Registration field | Type                                                                    | Default                  |
| ------------------ | ----------------------------------------------------------------------- | ------------------------ |
| `selector`         | `DocumentSelector`                                                      | `{ language: "svelte" }` |
| `components`       | `(document, { context, range }) => SurroundComponent[] \| Promise<...>` | required                 |
| `insertImport`     | `(document, SurroundImport) => SurroundInsert                           | undefined`               | the framework's insert |

`SurroundComponent` is `string | { name: string; attributes?: string; label?: string; importFrom?: string;
isDefaultImport?: boolean }`: `attributes` go inside the opening tag, `label` replaces the title `Surround with <name>`.
With `importFrom` the action also adds `import { Name } from "<importFrom>"` (`import Name from` with
`isDefaultImport`) to the instance `<script>`, or a new `<script>` at the top, unless the name is imported already. The
framework's own insert reads the text; an extension that has a parser passes `insertImport(document, { name, from,
isDefault })`, which answers the `{ offset, text }` to insert (`SurroundInsert`) or `undefined` for nothing, and it is
the only insert then

```ts
import { defineSurround } from "vscode-svelte/entrypoints";

export default defineSurround({
  components: document => componentsOf(document),
  // optional: your own parser decides where the import goes
  insertImport: (document, spec) => importInsertOf(document.getText(), spec)
});
```

### CSS custom properties

`defineCssProperties` (registration type `CssPropertiesRegistration`) lists the custom properties an extension defines (`{ name, syntax?, light?, dark?, description? }`,
`syntax` as `@property` writes it). Each `var(--name)` of one of them, in a stylesheet, a `<style>` block or a `style=`
attribute, gets the value it resolves to as an inlay hint before the `var`: `4px`, or `1 | 0.8` when the light and dark
themes differ, each value cut at 32 characters, with the whole declaration in the tooltip. A colour gets no hint, since
its swatch shows it. `properties` may be a function and `hasValueHints` a function, both asked on every request, so a
setting switches the hints with no reload; the hints are asked for again when any setting changes

| Registration field | Type                                                      | Default                                      |
| ------------------ | --------------------------------------------------------- | -------------------------------------------- |
| `selector`         | `DocumentSelector`                                        | `svelte`, `css`, `scss` and `less` documents |
| `properties`       | `CssCustomProperty[] \| (context) => CssCustomProperty[]` | required                                     |
| `hasValueHints`    | `boolean \| (context) => boolean`                         | `true`                                       |

```ts
import { defineCssProperties } from "vscode-svelte/entrypoints";

export default defineCssProperties({
  properties: [{ name: "--corner-radius", syntax: "<length>", light: "4px" }]
});
```

### The Svelte language server's rows (`vscode-svelte/svelte-completions`)

`hookSvelteCompletions(hook)` joins an extension to the completions, resolved rows and hovers of the Svelte language
server, through the middleware of its client; the wrapper is put in once and shared with the symbol docs. A `SvelteHook`
may hold `matches(document)`, `provide({ document, position, result })`, `resolve({ asked, resolved })` and
`hover({ document, position, result })`; the types `SvelteCompletions` and `SvelteHover` are what they take and answer.
Dispose what it returns and the hook leaves

`defineSvelteCompletions(hook)` is the same hook as an entrypoint, with nothing to register by hand: it joins on activation
and leaves when the entrypoint is swapped out. `export default defineSvelteCompletions({ provide: ({ result }) => ... })`

### State the entrypoints share

`defineShared(create)` declares state that a language feature's `createProvider` and an editor previews' `find` both read.
`const sharedService = defineShared(context => createService(context))` in one module; every entrypoint that imports it
calls `sharedService(context)` and gets the one value, made on the first ask for that extension's context

### Documentation of symbols

`defineSymbolDocs` documents the symbols an extension adds, in every language of the files `selector` matches: tags,
props and their values, directives and snippets in `.svelte` markup, CSS properties, values and custom properties in a
`.css`, `.scss`, `.less` file or a `<style>` block, and members, option keys and strings in a script. Each symbol is
written once, as a `SymbolDoc`, and that one entry is the hover and the documentation of the completion row. It follows
`intellij-svelte`'s `defineSymbolDocs`: the same `SymbolKind`, `SymbolDoc`, `SymbolValueDoc`, `SymbolContext`,
`SymbolDocResolver` and `symbolAt`. A CSS property or value doc's footer is one row: the MDN page or verified anchor first (`vscode-svelte/doc-links`), then the doc's own `url` and `label` as the vendor page, each URL once

| Registration field | Type                                            | Default                                                                                                            |
| ------------------ | ----------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `selector`         | `DocumentSelector`                              | required                                                                                                           |
| `symbols`          | `readonly SymbolDoc[]`                          | `[]`                                                                                                               |
| `resolvers`        | `readonly SymbolDocResolver[]`                  | `[]`                                                                                                               |
| `propType`         | `(context) => string                            | undefined`: the declared type name of the prop an attribute sets (read `context.source`)                           | none                    |
| `typeResolvers`    | `readonly (({ typeName, context }) => SymbolDoc | undefined)[]`: docs for that type name, for a prop nothing else documents (a user component's `glyph: GlyphInput`) | `[]`                    |
| `when`             | `(document) => boolean                          | Promise<boolean>`                                                                                                  | every matching document |
| `complete`         | `readonly SymbolKind[]`                         | `[]`                                                                                                               |
| `enrichSvelte`     | `boolean`                                       | `true`                                                                                                             |
| `onDocs`           | `(docs: SymbolDocsController, context) => void` | none                                                                                                               |

`SymbolPropType`, `SymbolTypeResolver` and `SymbolSource` are the types of `propType`, `typeResolvers` and `SymbolContext.source` (the text and path of the hovered document). The framework merges: a prop no listed symbol or resolver documents is looked up by the type `propType` names; the extension resolves the type (with the TypeScript API) and writes the docs

- `SymbolDoc`: `{ kind, name, parent?, owner?, title?, syntax?, description, values?: SymbolValueDoc[], expands?,
  example?, url?, label? }`. `url` is first-class: the popup ends with a link to it, titled `label` or "Documentation".
  A `SymbolValueDoc` (`{ name, description?, expands?, url?, label? }`) carries its own link, shown when the value is
  hovered or completed, in one footer row with the property's; the same URL is shown once
- `SymbolKind` tells the parts of CSS apart: `CSS_PROPERTY`, `CSS_VALUE`, `CSS_CUSTOM_PROPERTY`, `CSS_FUNCTION`
  (`oklch()`), `CSS_AT_RULE` (`@media`), `CSS_PSEUDO` (`:nth-child()`, `::before`) and `CSS_UNIT` (`cqi`). A function or
  a number with a unit that nothing documents as such is looked up as a `CSS_VALUE` of the text written (`oklch`, `12px`)
- `symbols` are found by kind, name and `parent` (the property of a value, the object of a member, the tag of an
  attribute); `resolvers` (`(context) => SymbolDoc | undefined`) answer what is too many to list, such as every
  enum member, when no listed symbol matches
- The hover is VS Code's own `Hover` of the text under the pointer, added to the ones other providers answer, so write
  only what the built-in providers do not know
- Completion: a row that a language server lists (the Svelte server's rows) gets the documentation through that
  client's middleware, set once and when the row resolves, appended to what the server wrote and never repeated. No
  second row is added. `complete` names the kinds of listed symbol to offer as rows of their own, only for the ones
  that no provider of the language lists; the `values` a listed property or attribute declares are offered as the
  rows of `CSS_VALUE` and `MARKUP_ATTRIBUTE_VALUE`
- In `.css`, `.scss` and `.less` VS Code's own CSS service lists its names and no extension can enrich or hide its rows
  (its data wins over `css.customData` of the same name), so a row is offered only for a name it does not list, such as
  `-winui-*` values; for a name it lists, the documentation is in the hover. VS Code shows no picture in a row, only a
  kind icon: a drawing is in the hover and the documentation of the row

| File type                | Rows                                                  | Documentation                                    | Picture                           |
| ------------------------ | ----------------------------------------------------- | ------------------------------------------------ | --------------------------------- |
| `.svelte`                | The Svelte server's rows, and ours for kinds it lacks | Added to each row, and in the hover              | Documentation and hover           |
| `.css`, `.scss`, `.less` | VS Code's rows; ours only for names it lacks          | Hover for every name; row documentation for ours | Hover and our rows' documentation |
| Other languages          | Ours, for the kinds asked                             | Row and hover                                    | Documentation and hover           |

- `when(document)` (sync or a promise) says whether a matched document is documented at all, such as a project that
  uses the library; asked on each hover and completion
- `onDocs` gets the `SymbolDocsController`: `hover({ text, path?, offset })`, `markdownFor(query)`, `find(query)`,
  `list({ kind, parent? })` and `symbolAt({ text, path?, offset })`. `path` (a file name) says which language a
  whole file is; without one, `<style>` and `<script>` blocks are read as their languages and the rest as markup

```ts
import { defineSymbolDocs, SymbolKind } from "vscode-svelte/entrypoints";

export default defineSymbolDocs({
  selector: ["svelte", "css", "typescript"],
  symbols: [{ kind: SymbolKind.CSS_PROPERTY, name: "-x-y", description: "Does y.", url: "https://x.dev/y" }]
});
```

Differences from `intellij-svelte`: it returns `{ hover, htmlFor, find, list }` for the caller to hand to
`defineHover`; here the entrypoint registers the hover itself and `onDocs` hands out the same functions. The popup is
markdown (`markdownFor`), not HTML (`htmlFor`); `symbolAt` and the ranges are offsets in the text, as there. The
documentation of the Svelte server's rows is an addition of this side, and `selector`, `complete`, `enrichSvelte` and
`onDocs` have no counterpart

`swapMemory(name)` hands plain data from one hot swap to the next

```ts
import { defineBackground, swapMemory } from "vscode-svelte/entrypoints";

const memory = swapMemory("myExtension.visits");
let visits = 0;

export default defineBackground({
  main({ subscriptions }) {
    const kept = memory.take();
    visits = typeof kept === "number" ? kept : 0;
    subscriptions.push({ dispose: () => memory.keep(visits) });
  }
});
```

Types: `BackgroundOptions`, `CommandOptions`, `TextEditorCommandOptions`, `Command`, `WebviewViewRegistration`, `CustomEditorRegistration`, `CustomTextEditorRegistration`,
`CustomReadonlyEditorRegistration` are the arguments above; `Entrypoint` is what a file may export by default;
`EntrypointKind` names the kinds

### Title bar actions

`defineTitleBarAction` puts one command button in the editor's title bar, a view's title bar, the window's title bar
and the status bar, with an icon and a title for each state, so one action is a button, a toggle or a cycle. `build`
and `dev` write the action's own command (for the Command Palette) and one hidden command per state, whose menu entries
show while the action is in that state (context key `<command>.state`). The state is kept in the workspace state, so a
hot swap or a reload shows the same one. Guide: [Title bar](docs/guide/title-bar.md)

```ts
export default defineTitleBarAction({
  command: "lab.wrap",
  title: "Toggle Wrap",
  states: [
    { id: "off", title: "Wrap", icon: "$(word-wrap)" },
    { id: "on", title: "Unwrap", icon: "assets/unwrap.svg", text: "Wrapped" }
  ],
  places: [{ place: TitleBarPlace.EDITOR_TITLE }, { place: TitleBarPlace.STATUS_BAR, side: StatusBarSide.RIGHT }],
  run: ({ state, setState }) => setState(state === "on" ? "off" : "on")
});
```

| Field          | Type                                                      | What it is                                                                                    |
| -------------- | --------------------------------------------------------- | --------------------------------------------------------------------------------------------- |
| `command`      | `string`                                                  | The action's command; each state's is `<command>.<state id>`                                  |
| `title`        | `string`                                                  | Its name in the Command Palette, and the status bar item's name                               |
| `category`     | `string?`                                                 | What the Command Palette puts before the title                                                |
| `states`       | `{ id, title, icon?, text? }[]` (one at least)            | A state's title is the button's tooltip; `text` is for the status bar                         |
| `initialState` | `string?`                                                 | The state before any is stored; the first when absent                                         |
| `places`       | `TitleBarPlacement[]`                                     | `{ place, when?, order? }`, `viewId` for `VIEW_TITLE`, `side` and `priority` for `STATUS_BAR` |
| `run`          | `(event: TitleBarActionEvent) => unknown`                 | A press anywhere: `{ state, setState, args, context }`                                        |
| `onAction`     | `(controller: TitleBarActionController, context) => void` | The controller, to change the state from elsewhere                                            |

- `TitleBarPlace`: `EDITOR_TITLE` (`editor/title`), `EDITOR_TITLE_RUN` (`editor/title/run`), `VIEW_TITLE`
  (`view/title`), `TITLE_BAR` (`titleBar`, proposed: needs `contribTitleBar` in `enabledApiProposals`, so it is not for
  the Marketplace), `STATUS_BAR`. `StatusBarSide`: `LEFT`, `RIGHT`
- `setState(id)` resolves once the menus and the item show the state; calls apply in order, so the last one wins; an
  unknown id rejects with a `RangeError`
- Icons are the one `Icon` model. A title bar reads the icon from the manifest, so there it takes a codicon
  (`"$(name)"`, `{ codicon }`) or a file of the extension (a path, `{ png }`); `build` names the command whose `svg`,
  `dataUri`, `text` or `glyph` icon it cannot write. The status bar shows a codicon or a `text` icon before `text`
- Not offered by VS Code: the command center (only VS Code's own commands go there), images in the status bar (text
  and codicons only), and a webview in any title bar or the status bar: a Svelte component goes in a webview view
  (`defineWebviewViewProvider`), which a title bar action can open with `<viewId>.focus`
- Types: `TitleBarActionRegistration`, `TitleBarActionData`, `TitleBarState`, `TitleBarPlacement`,
  `TitleBarActionController`, `TitleBarActionEvent`

### The gutter

Three entrypoints draw beside lines; [the gutter guide](docs/guide/gutter.md) has the icon shapes and what VS Code cannot
match. Names match `intellij-svelte` (`defineMarkers`, `LineMarker`, `GutterClick`, `defineColors`, `ColorInformation`,
`ColorChange`), with a `selector` in place of its `filePatterns`

`defineMarkers` draws an `Icon` (`"$(codicon)"`, a path, `{ svg }`, `{ png }`, `{ dataUri }`, `{ text }`, `{ glyph }`)
beside a line. VS Code has no gutter click, so a marker's click and menu run from its popup's links, a CodeLens and the
line number's right-click menu

| Registration field | Type                                                  | Default    |
| ------------------ | ----------------------------------------------------- | ---------- |
| `selector`         | `DocumentSelector`                                    | every file |
| `run`              | `(document, context) => LineMarker[] \| Promise<...>` | required   |
| `hasCodeLens`      | `boolean`                                             | `false`    |
| `lineMenuCommand`  | `string`, listed under `editor/lineNumber/context`    | none       |

`LineMarker` is `{ line? | offset?, icon?, tooltip?, label?, popup?, onClick?(GutterClick), target?: LinkTarget \|
LinkTarget[], menu?: { title, run(GutterClick) }[], alignment?: GutterAlignment }`; `GutterClick` is `{ line, document }`. The gutter types are `GutterEntrypoint` (the union of the three kinds),
`MarkersRegistration`, `GutterTextRegistration` (its lines are `GutterTextLine`), `ColorsRegistration`, `GutterMenuItem`
(`{ title, run }`), `GutterAlignmentValue` (`center`, `fit`, `fill`) and `GlyphIcon` (`{ glyph }` of the shared `Icon`)

```ts
import { defineMarkers } from "vscode-svelte/entrypoints";

export default defineMarkers({
  run: () => [{ line: 0, icon: "$(bug)", tooltip: "Starts here", onClick: ({ line }) => console.log(line) }]
});
```

`defineGutterText` writes a column of text before the lines, as blame does: `run` answers `{ line, text, color?,
background?, tooltip?, onClick? }[]` (a colour is CSS or a theme colour id), `width` fixes the column in characters,
`isEnabled: false` hides it

```ts
export default defineGutterText({ run: () => [{ line: 0, text: "avi 2d", tooltip: "Two days ago" }] });
```

`defineColors` gives each `{ start, end, color: "#rrggbb" }` that `run` answers a square that opens the picker;
`present({ document, start, end, color })` writes the picked colour, hex when it answers nothing

```ts
export default defineColors({
  run: document => hexColors(document.getText()),
  present: ({ color }) => color.toUpperCase()
});
```

### Web requests

In `dev`, a host module's bare `fetch` outlives hot swaps ([Web requests across hot swaps](docs/guide/web-apis.md)). `defineRequest`
makes an entrypoint whose handler gets each response, in the version that runs when it arrives:

```ts
// entrypoints/summary.ts
import { defineRequest } from "vscode-svelte/entrypoints";

export default defineRequest<{ title: string }>({
  id: "summary",
  async onResponse({ response, tag, context }) {
    await context.workspaceState.update(tag?.title ?? "", await response.text());
  }
});
```

Another module imports it and calls `summary.send({ input, init?, tag? })`, with the arguments of `fetch`. A failed
request and a handler that throws go to `onError({ error, tag, context })`, or are logged; `send` does not reject.

`dev` sends them the way VS Code would: the `http.proxy*` settings, the proxy variables, the system's proxy and
`NODE_EXTRA_CA_CERTS` (no PAC script, Kerberos or NTLM). With `http.fetchAdditionalSupport` off, the extension host's
own `fetch` sends and nothing outlives a swap.

`init.identity` (`{ key?, principal? }`) says what identifies a request in `dev`; a build's `fetch` ignores it.

Types: `RequestRegistration`, `RequestSend`, `RequestHandover`, `RequestFailure`, `RequestIdentity`, `RequestChannel`

## Showing a page (`vscode-svelte/webview`)

```ts
import type { Uri, WebviewViewProvider } from "vscode";
import { showPage } from "vscode-svelte/webview";

export function createProvider(extensionUri: Uri): WebviewViewProvider {
  return {
    resolveWebviewView(view) {
      const shown = showPage({
        webview: view.webview,
        extensionUri,
        page: "counter",
        isMessage: (value): value is "ready" => value === "ready",
        onMessage: () => void view.webview.postMessage({ count: 1 }),
        allow: { methods: ["env.openExternal"] },
        onDidDispose: view.onDidDispose
      });
      view.onDidDispose(() => shown.dispose());
    }
  };
}
```

Also: `preview` (HTML until the page calls `removePreview`), `pageHtml`, `pageOptions`, `publicUrl`,
`devPageHtml`, `devPagesOrigin`, and `createWindowBridge({ webview, allow })` for a shell of your own.
`showPageInset` of `vscode-svelte/inset` returns `undefined` unless VS Code allows the `editorInsets` proposal

The `color-scheme` of a page follows VS Code's theme, so `light-dark()`, the system colors and the browser's own controls
do. It is set on the `body`, in the page's lowest layer: any rule of yours wins. Leave the root alone, since a dark
`:root` paints the page over VS Code's background

A page gets a strict Content Security Policy and the built pages as its local files. `csp` (`PageCsp`: `connect?`,
`img?`, `font?`, `media?`, `frame?`, one source in each entry) adds sources, and `options` (`PageOptions`: VS Code's
`WebviewOptions` without `enableScripts`) adds to the webview's own; further `localResourceRoots` join the pages'. Under
`dev` an edit of either applies to an open page in its document ([State across hot swaps](docs/guide/web-apis.md)).

| Type                 | Fields                                                                                                                   |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `ShownPage<Message>` | `webview`, `extensionUri`, `page`, `preview?`, `csp?`, `options?`, `isMessage?`, `onMessage?`, `allow?`, `onDidDispose?` |
| `WindowAllowance`    | `methods?`, `commands?`, `externalSchemes?`; everything left out is refused                                              |
| `Page`               | `webview`, `extensionUri`, `page`, `preview?`, `csp?` (for `pageHtml`)                                                   |
| `DevPage`            | `origin`, `page`, `cspSource`, `preview?`, `csp?` (for `devPageHtml`)                                                    |
| `WebviewPublicFile`  | `webview`, `extensionUri`, `file` (for `publicUrl`)                                                                      |
| `InsetPage<Message>` | `ShownPage` without `webview` and `onDidDispose`, plus `editor`, `lines`, `placement`, `height`, `isSticky?`             |
| `PageInset`          | `editor`, `line`, `height`, `webview`, `onDidDispose`, `dispose()`                                                       |
| `ShownInset`         | `PageInset` plus `update(change: InsetChange): Promise<void>`; what `showPageInset` returns                              |
| `InsetChange`        | `lines?`, `placement?`, `height?`                                                                                        |

`vscode-svelte/inset` also exports `InsetPlacement` (`ABOVE: "above"`, `BELOW: "below"`) and `InsetLines`, a zero-based
line or a `{ start: { line }, end: { line } }` span such as a `Range`. `above` goes before the first line and `below`
after the last. `PageInset.line` is VS Code's own number, the line the inset is below: -1 above line 0.
With `isSticky`, `height` is the most the inset takes: the code in `lines` gets the room first (never leaving the inset
under a third of the visible lines), and `PageInset.height` is the height in use. VS Code cannot move an inset, so each
move loads the page anew with the state it kept through `setState`, showing a picture of the old page meanwhile
([What a move does](docs/guide/entrypoints.md))

`PAGES_OUT_FOLDER` (`out/pages`) is where `build` writes the pages

## Pages (`vscode-svelte/page`)

`entrypoints/<name>/main.ts`:

```ts
import { mount } from "svelte";
import { linkToHost } from "vscode-svelte/page";

import App from "./App.svelte";

interface HostMessage {
  count: number;
}

function isHostMessage(value: unknown): value is HostMessage {
  return typeof value === "object" && value !== null && "count" in value && typeof value.count === "number";
}

const target = document.getElementById("app");
if (target === null) {
  throw new Error("The page shell has no #app element");
}

mount(App, {
  target,
  props: {
    host: linkToHost<"ready", HostMessage>(isHostMessage)
  }
});
```

`App.svelte`:

```svelte
<script lang="ts">
  import { Button } from "vscode-svelte/components";
  import type { HostLink } from "vscode-svelte/page";

  const { host }: { host: HostLink<"ready", { count: number }> } = $props();

  let count = $state(0);

  $effect(() => {
    const stopReceiving = host.onMessage(message => (count = message.count));
    const stopWatching = host.onHostSwap(() => host.post("ready"));
    host.post("ready");
    return () => {
      stopReceiving();
      stopWatching();
    };
  });
</script>

<Button onclick={() => host.post("ready")}>Count: {count}</Button>
```

Also: `getWebviewApi()`, `onHostMessage`, `onHostSwap`, `publicUrl("/logo.svg")`, `removePreview()`

Types: `WebviewApi` (`postMessage`, `getState`, `setState`), `HostLink<Outgoing, Incoming>` (`post`, `onMessage`,
`onHostSwap`; the last two return their stop function), `HostMessages<Message>` (`isMessage`, `onMessage`)

### Graphics (`vscode-svelte/page`)

Canvas 2D, `OffscreenCanvas` in a worker, WebGL, WebGL 2 and WebGPU all work in a page (the matrix probes them in a
real VS Code). What a scene keeps across a hot swap:

```svelte
<script lang="ts">
  import { keep, keepCanvas, placeCanvas, renderLoop } from "vscode-svelte/page";

  import fragment from "./cube.frag?raw";

  const canvas = keepCanvas("cube");
  const gl = keep({ key: "cube:gl", create: () => canvas.getContext("webgl2") });
  const spin = keep({ key: "cube:spin", create: () => ({ angle: 0 }) });

  $effect(() => {
    if (!gl) return undefined;
    return renderLoop({
      key: "cube",
      frame: () => {
        const program = keep({
          key: "cube:program",
          deps: [fragment],
          create: () => link(gl, fragment),
          dispose: old => gl.deleteProgram(old)
        });
        spin.angle += 0.01;
        draw(gl, program, spin.angle);
      }
    });
  });
</script>

<div {@attach placeCanvas(canvas)}></div>
```

| Function                                 | Does                                                                                                    |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| `keep({ key, create, deps?, dispose? })` | The value under `key`, made once; changed `deps` dispose it and make it anew. The latest `dispose` runs |
| `release(key)`                           | Disposes and forgets the value under `key`                                                              |
| `keepCanvas(key)`                        | A kept `<canvas>`, so its context (2D, WebGL, WebGPU) outlives remounts                                 |
| `placeCanvas(canvas)`                    | Attachment that puts the canvas into an element and takes it out on cleanup                             |
| `renderLoop({ key, frame })`             | One `requestAnimationFrame` loop per key; a swap replaces `frame`. Returns stop, for `$effect`          |
| `startWorker(url)`                       | A worker of `new URL("./x.worker.ts", import.meta.url)`, bundled and started from a `blob:` URL         |

Types: `Keeping<T>` (what `keep` takes), `Looping` (what `renderLoop` takes)

- Keep a WebGPU `GPUDevice` the same way: `keep({ key, create: () => adapter.requestDevice(), dispose: d => d.then(x => x.destroy()) })`
- A worker given an `OffscreenCanvas` must be kept: a canvas transfers its control once
- A webview refuses a worker of another origin than its page's, which its files are. These start from a `blob:` URL
  instead, in `dev` and after `build`: `startWorker(url)`, `new Worker(url)` and `new SharedWorker(url)`, where `url` is
  written out as `new URL("./x.worker.ts", import.meta.url)`, and `import Scene from "./x.worker.ts?worker"` (or
  `?sharedworker`; `&inline` changes nothing). `?worker&url` gives a URL for `startWorker`
- Such a worker is bundled as a module, whatever `type` says: TypeScript, imports of source files and packages, imports
  by attribute (`text`, `json`), top-level `await` and `import.meta.url` work in it, `importScripts` does not. A plugin it
  needs goes in `worker.plugins` of the pages' Vite config. An edit of it swaps the module that starts it; a worker in
  `keep` goes on until `release`
- A worker is one script that the page starts from its text, dynamic imports included, since a worker's requests for the
  extension's files reach nothing in VS Code 1.149 and later. What a worker imports with `?url`, or names by
  `new URL("./model.bin", import.meta.url)`, is therefore in it as a `data:` URL, which it may `fetch`. It cannot load the public files itself: `fetch` them in the page
  and post them. Set `onmessage` before the first top-level `await`, as no browser keeps the messages that come sooner
- A worker that a package of `node_modules` starts by itself works after `build` only: under `dev` the package's script
  is served as it is, and the webview refuses the worker
- A `SharedWorker` is one for the page that starts it, however often; two views, or two panels of a page, each have
  their own. Share through the extension host instead
- Shaders: `import source from "./a.frag?raw"`; textures, models and `.wasm`: `?url`. The page policy allows
  `'wasm-unsafe-eval'`, `blob:` workers and `blob:` images
- npm graphics libraries (three and the like) are ordinary page dependencies, served by the dev server and
  bundled by `build`

## Other modules

| Import                     | Holds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `vscode-svelte/window`     | `window`, `env`, `commands` called from a page, within the host's `allow`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `vscode-svelte/native`     | Host side helpers over VS Code's own UI; see below                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `vscode-svelte/components` | Svelte controls; see [Components](#components)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `vscode-svelte/guard`      | `createGuard(schema)` for `zod` and `zod/mini` schemas                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| `vscode-svelte/es`         | Imported for its effect: the APIs of ES2025 to ES2027 that an older VS Code lacks, and their types; see [The latest JavaScript](#the-latest-javascript-vscode-sveltees)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| `vscode-svelte/vite`       | `latestSyntax()`, a plugin for the pages' Vite config: `plugins: [svelte(), latestSyntax()]` has `svelte-check` and the editor's Svelte extension take `using` in a component as `dev` and `build` do                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `vscode-svelte/doc-links`  | `resolveDocLink`, `resolveDocLinks`, `mdnLabel`, `mdnValueUrl`, `withDocReferences`, `DocLink`, `DocSubject`: the MDN page or verified anchor of a CSS, HTML or JS symbol, then a plugin's own page (a `vendor`), in `intellij-svelte/doc-links`' names; the symbol docs footer uses them, so a CSS value's doc shows `MDN: cursor \| <vendor label>` in one row; `withDocReferences({ data, links? })` adds `references` to a generated `css.customData` file, which VS Code's own CSS hover renders as links                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| `vscode-svelte/markdown`   | `previewMarkdown(markdown)`: a `MarkdownString` whose data-URI images are `<img>` with a width and height (so a hover is laid out before the image loads); `sizedImages`, `imageSizeAttributes`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `vscode-svelte/css-data`   | `cssKeywordDocs()`: the `SymbolDoc`s of intellij-svelte's `css-keywords.json`: every CSS property with its page (MDN's, else that of its standard) and each value's sentence and link (the anchor of the page that explains it, else the property's), the words every property takes (`inherit`, `initial`, ...), `transparent`, `currentColor`, the system colours and the named colours with their hex and a swatch, and every function, at-rule, pseudo-class, pseudo-element and unit; generated by `bun run gen:mirror`, never edited here. `vscode-svelte/css-data/missing.json` is `css.customData` of the properties, at-rules, pseudo classes and pseudo elements of the standards that the oldest or the newest supported VS Code reports as unknown (`rule`, `corner-shape`, `@function`, `::column`, ...), for `contributes.css.customData`; customData cannot change a name VS Code lists. A built extension documents them by itself, with no `defineSymbolDocs` (`cssKeywords: false` in `vscode-svelte.config.ts` turns that off; an entrypoint that already documents CSS brings them and nothing is shown twice; `dev` does not do this yet). `defineSymbolDocs` includes them when its selector reaches `css`, `scss`, `less` or `svelte` (`cssKeywords: false` turns that off; symbols you list win by name); the built-in CSS text stays first in a popup and these add what it lacks and the links |
| `vscode-svelte/html-data`  | `htmlAttributeDocs()`: the `SymbolDoc`s of intellij-svelte's `html-attributes.json`: every HTML attribute (global, or of a tag) with its sentence and MDN or W3C link, each value with its own; generated by `bun run gen:mirror`, never edited here. `vscode-svelte/html-data/missing.json` is `html.customData` of the elements and attributes browsers have and VS Code's own data lacks (`command` and `commandfor` of a button, `closedby`, `shadowrootmode`, `fetchpriority` of a link, ...), for `contributes.html.customData`; VS Code merges attributes but not elements, so with it the elements that gain an attribute, such as `button`, are offered twice after a `<`. A built extension documents them by itself (`htmlAttributes: false` in `vscode-svelte.config.ts` turns that off; an entrypoint that documents HTML already brings them), and `defineSymbolDocs` includes them when its selector reaches `html` or `svelte` (`htmlAttributes: false` opts out)                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `vscode-svelte/css-values` | `cssValuePictures({ text, path, scale })`: an SVG drawing for each gradient, shadow, transform, filter, shape (`clip-path`, `shape-outside`, `offset-path`, `corner-shape`), easing, `font` and `font-family` value in a stylesheet, a `<style>` block or a `style=` attribute, for the one a custom property holds and the first of an `if()`, in every color space and unit the standards have; a value that depends on the page, such as a gradient with a `var()` or `currentcolor`, has none (`CssValuePicture`: `{ property, start, end, svg }`, offsets in `text`); `valuePicture({ property, value, scale })` for one value; pure, no `vscode`. Hand `svg` to a hover as a data-URI image through `previewMarkdown`; `keywordPicture({ property, value, foreground? })` is the drawing of a discrete keyword (`cursor: grab`, `display: flex`, tables generated by `bun run gen:mirror` from intellij-svelte's `css/previews/drawings`, never edited here, a vendor-prefixed spelling taking its twin's), and a listed `CSS_VALUE` symbol of `defineSymbolDocs` shows it before its description in the hover and the row's documentation unless the description holds its own picture                                                                                                                                                                                                                            |
| `vscode-svelte/pade`       | `findPadeSession(options?)`: the PADE agent session offering the open folder, or `undefined`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |

```ts
import { createGuard } from "vscode-svelte/guard";
import * as z from "zod/mini";

export const isReady = createGuard(z.object({ type: z.literal("ready") }));
```

```ts
import { env, window } from "vscode-svelte/window";

const fruit = await window.showQuickPick(["Apple", "Banana"]);
await env.clipboard.writeText(fruit ?? "");
```

### `vscode-svelte/window`

`window` (quick pick, input box, messages, dialogs, progress, `activeTextEditor()`, `showTextDocument(path, options)`,
`showWorkspaceFolderPick(options)`, `activeColorTheme()`, `onDidChangeActiveTextEditor`, `onDidChangeActiveColorTheme`),
`workspace` (`getConfiguration(section).get(key)`, `getConfiguration(section).update(key, value, target)`,
`onDidChangeConfiguration(settings, listener)`, `createFileSystemWatcher(path, listener)`, `fs.readFile(path)`,
`fs.readDirectory(path)`, `fs.stat(path)`, `fs.writeFile(path, text)`), `env` (`language()`, `appName()`, `uiKind()`,
`clipboard`, `openExternal`) and `commands.executeCommand`. The types are VS Code's, cut to what a page may use: `MessageItem`,
`MessageOptions`, `QuickPickItem` (`iconId` for the icon), `QuickPickItemKind`, `QuickPickOptions`, `InputBoxOptions`
(no `validateInput`), `OpenDialogOptions` and `SaveDialogOptions` (URIs as strings), `ProgressOptions`,
`ProgressLocation`, `Progress`, `CancellationToken`, `TextEditor` (a snapshot: `uri`, `languageId`, `selection`,
`selectedText`), `Range`, `Position`, `ShowTextDocumentOptions`, `ColorTheme`, `ColorThemeKind`, `FileType`,
`FileStat` (no URI), `FileChange` (`type`, `path`), `FileChangeType`, `WorkspaceFolder` (`name`, `index`, no URI),
`WorkspaceFolderPickOptions`, `ConfigurationTarget`, `UIKind`, `FolderOptions`, `ConfigurationChange` (`affected`), `Subscription` (`ready`, `dispose`)

Everything is refused unless the host's `allow` names it:

| `allow` key             | Allows                                                                                       |
| ----------------------- | -------------------------------------------------------------------------------------------- |
| `methods`               | calls by name, such as `window.activeTextEditor`                                             |
| `events`                | `window.onDidChangeActiveTextEditor`, `window.onDidChangeActiveColorTheme`                   |
| `writableConfiguration` | settings `getConfiguration().update` may write; covered as in `configuration`                |
| `commands`              | command ids for `commands.executeCommand`                                                    |
| `configuration`         | settings to read and watch; `editor` covers `editor.fontSize`                                |
| `files`                 | paths to read, list, stat and watch, and to open with `window.showTextDocument` in `methods` |
| `writableFiles`         | paths `workspace.fs.writeFile` may create or overwrite; covered as in `files`                |
| `externalSchemes`       | URI schemes for `env.openExternal`                                                           |

Paths are relative to a workspace folder (`folder` names it; the first by default), `/` separated, without a trailing
slash. `""` in `files` allows the whole folder. Paths through a symbolic link are refused, as are files over 2 MiB.
Writing needs the writable list and reading the readable one; nothing reaches secrets, authentication,
`machineId`, terminals, tasks or registrations. Settings can hold secrets, and the editor snapshot carries the selected text of any file, outside the workspace too.
Subscriptions outlive host swaps (changes made during one are not delivered); dispose them when the component goes. A
call the swapped host can no longer answer rejects

### `vscode-svelte/native`

| Function                                          | Resolves with or returns                     | Types                                                             |
| ------------------------------------------------- | -------------------------------------------- | ----------------------------------------------------------------- |
| `pickValue(options)`                              | the value chosen, `undefined` when dismissed | `PickOptions`, `PickItem`, `PickSeparator`, `PickButton`          |
| `pickValues(options)`                             | the values accepted, or `undefined`          | `PickControls` (`setItems`, `hide`), given to `onButton`          |
| `askText(question)`                               | the text, or `undefined`                     | `TextQuestion`, `Validation`                                      |
| `notify({ severity, message, actions })`          | the pressed action's value, or `undefined`   | `Notification`, `NotificationAction`, `Severity`                  |
| `runWithProgress({ title, place, task })`         | the task's result                            | `ProgressTask`, `ProgressReport`, `Place`                         |
| `showStatus({ item, view })`                      | nothing; redraws the status bar item         | `StatusView`, `Standing`                                          |
| `markdownTooltip({ markdown, commands })`         | a `MarkdownString` without raw HTML          | `MarkdownTooltip`                                                 |
| `createThreadView(options)`                       | `{ show(state), hide(), dispose() }`         | `ThreadViewOptions`, `ThreadState`, `ThreadComment`, `ThreadView` |
| `createDataTree({ roots, childrenOf, describe })` | `{ provider, refresh, dispose }`             | `DataTree`, `NodeView`, `NodeChildren`                            |

A `NodeView` takes `id`, `label`, `description`, `tooltip`, `iconId` with `iconColor` (a theme color's id),
`isHighlighted`, `isChecked` (a checkbox), `contextValue`, `command` and `children`. `DataTree` also takes `parentOf`,
which `TreeView.reveal` needs

#### Long-lived work that a swap must not cut short

Anything that runs long, whether an upload, a sync loop, a poller, a server loop, a child process, a session or
indexing, can run detached: outside the generation that started it, so a hot swap leaves it running. Its `signal`
aborts only on the user's cancel (`cancel()`), the end of the extension, or `maxMinutes` (default
`DEFAULT_MAX_OPERATION_MINUTES`, 30). `runDetached` takes a `DetachedParts<Result>`, its `task` a `DetachedContext`,
`port(guard)` answers an `OperationPort<Value>` (`post`, `latest`, `subscribe`), and `holdResource` takes a
`ResourceSpec<Resource>`

| Function                                                      | Returns                                                                              |
| ------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| `runDetached({ name, task, reuse?, isResult?, maxMinutes? })` | `DetachedHandle<Result>`: `done`, `port(guard)`, `cancel()`, `id`, `isReused`        |
| `operations.running(name)` / `operations.all()`               | the running `OperationView` (`done`, `port(guard)`, `cancel()`), or none             |
| `holdResource({ name, continuity, open, close, isResource })` | `Promise<HeldResource<Resource>>`: `resource`, `isTaken`, `port(guard)`, `release()` |

`task({ signal, post })` posts progress or state; any code reads it back with `port(guard)`, and values the zod guard
rejects are never read, so a changed shape from older code cannot leak through. `reuse: Reuse.BY_NAME` returns the
operation of that name that already runs, rather than a second. `holdResource` keeps what must outlive a generation
until released, by `Continuity`: `KEEP` (new code gets the same resource), `TRANSFER` (the same, and read the old code's
state through `port(guard).latest()`), `CLOSE_ON_SWAP` (closed at the swap; new code opens its own)

```ts
// A stream consumer
runDetached({
  name: "upload",
  task: ({ signal }) => pipeline(source, sink, { signal }),
  reuse: Reuse.BY_NAME,
  isResult: isUploaded
});
// A poller loop
runDetached({
  name: "poll",
  async task({ signal }) {
    while (!signal.aborted) await tick(signal);
  }
});
// A child process, kept across swaps
const server = await holdResource({
  name: "lsp",
  continuity: Continuity.KEEP,
  isResource: isChild,
  open: start,
  close: stop
});
// A session whose state the next version resumes
const session = await holdResource({
  name: "chat",
  continuity: Continuity.TRANSFER,
  isResource: isSession,
  open,
  close
});
const resumeFrom = session.port(isSessionState).latest();
```

A language server and a debug adapter, so that running code in debug mode keeps its breakpoints and stepping through an
edit of the extension:

```ts
// The server process and its client: KEEP, so editing the extension never restarts the language server
const server = await holdResource({
  name: "lang-server",
  continuity: Continuity.KEEP,
  isResource: isServerProcess,
  open: signal => startServer({ signal }),
  close: stopServer
});
// The debug adapter belongs to one debug session: TRANSFER hands the new code the adapter and the breakpoints and
// stack the old code posted, and the session's end closes it
const adapter = await holdResource({
  name: `debug:${session.id}`,
  continuity: Continuity.TRANSFER,
  isResource: isAdapter,
  open: () => startAdapter(session),
  close: stopAdapter
});
adapter.port(isDebugState).post({ breakpoints, frame });
const sessionEnded = debug.onDidTerminateDebugSession(ended => ended.id === session.id && void adapter.release());
// A throwaway helper that should follow the code: CLOSE_ON_SWAP
await holdResource({
  name: "preview-watcher",
  continuity: Continuity.CLOSE_ON_SWAP,
  isResource: isWatcher,
  open,
  close
});
```

#### Terminals

[docs/guide/terminal.md](docs/guide/terminal.md) has the details

| Function                          | Returns                                                                                          |
| --------------------------------- | ------------------------------------------------------------------------------------------------ |
| `createTerminal(spec)`            | `TerminalHandle`: the running terminal of `spec.name`, else a new one; throws on the web         |
| `findTerminal(name)`              | the running `TerminalHandle` of that name, or `undefined`                                        |
| `isTerminalAvailable()`           | `false` on vscode.dev and github.dev, where `createTerminal` throws `TerminalUnavailableError`   |
| `selectionText()`                 | the active editor's selected text, or `undefined`                                                |
| `selectionReference({ format? })` | `@src/app.ts#L10-20`, or what `format(span: SelectionSpan)` makes; `undefined` without an editor |

`defaultReferenceFormat(span)` is the `ReferenceFormat` that `selectionReference` uses without `format`, and `SendOptions`
is the second argument of `sendText`. `TerminalSpec` is `{ name, command?, args?, cwd?, env?, icon?, place? }` (`icon` is the shared `Icon`, `place` a
`TerminalPlace`). `TerminalHandle` has `name`, `terminal`, `isReused`, `show({ shouldKeepFocus? })`,
`sendText(text, { shouldExecute?, isBracketedPaste? })`, `onExit(listener)` and `dispose()`. A hot swap never closes a
terminal; the new code takes it by name. There is no `onData`: VS Code's terminal output event is proposed API

```ts
const agent = createTerminal({ name: "Agent", command: "claude", icon: "$(sparkle)" });
agent.sendText(`${selectionReference()} `, { shouldExecute: false, isBracketedPaste: true });
```

### `vscode-svelte/pade`

`PadeSession` is `{ agent, send(text) }`; `send` resolves with a `PadeSendResult`, whose `status` is a
`PadeSendStatus` (`failed` also has `message`). `PadeSessionOptions` is `{ projectRoot?, environment? }`. Look the
session up again for each send

## Components

From `vscode-svelte/components`. Each also takes its element's own attributes, except `Tabs`

| Component          | Own props (`?` optional)                                                                       |
| ------------------ | ---------------------------------------------------------------------------------------------- |
| `Button`           | `appearance?`, `label?`, `description?`, `children`                                            |
| `IconButton`       | `label`, `description?`, `children`                                                            |
| `Checkbox`         | `checked?` (bind), `indeterminate?` (bind), `description?`, `children`                         |
| `RadioGroup`       | `label`, `options`, `value?` (bind)                                                            |
| `SegmentedControl` | `label`, `options` (`Segment[]`), `value?` (bind), `onselect?`                                 |
| `Select`           | `label`, `hideLabel?`, `options` (`(Option \| OptionGroup)[]`), `value?`, `icon?`              |
| `TextField`        | `label`, `value?` (bind), `type?` (`TextFieldType`), `description?`, `error?`                  |
| `TreeSelect`       | `label`, `options` (`isRow?`: not a heading), `value?` (bind), `icon?`, `onselect?`, `search?` |
| `TextArea`         | `label`, `hideLabel?`, `value?` (bind), `element?`, `autoGrow?`, `description?`, `error?`      |
| `Badge`            | `children`                                                                                     |
| `ProgressBar`      | `label`, `value?` (omit while unknown), `max?` (100)                                           |
| `ProgressRing`     | `label`                                                                                        |
| `LiveRegion`       | `role?` (`LiveRegionRole`, `status`), `atomic?`, `children?`                                   |
| `Divider`          | none                                                                                           |
| `Link`             | `href`, `label?`, `description?`, `children`                                                   |
| `Menu`             | `label`, `appearance?`, `direction?`, `align?`, `open?`, `trigger`, `children(close)`          |
| `MenuItem`         | `checked?`, `keepOpen?`, `label?`, `description?`, `children`                                  |
| `Table`            | `columns` (`TableColumn[]`), `rows`, `caption?`, `hideCaption?`, `heading?`, `cell?`           |
| `Tabs`             | `label`, `tabs` (`TabItem[]`), `selected?` (bind), `panel(id)`                                 |

`tooltip` also takes a `TruncatableTooltip` (`{ text, fullText }`), which shows `fullText` first only while the element cuts it short.
A `Checkbox` with `role="switch"` is drawn as a switch.

`tooltip(text)` is an attachment, VS Code’s hover in place of `title`: `<button {@attach tooltip(text)}>`

Value sets: `ButtonAppearance`, `TextFieldType`, `MenuDirection`, `MenuAlign`, `LiveRegionRole`; shapes: `Option`,
`Segment`, `TabItem`, `TableColumn`, `Labelled` (`label` or text children, which `TextField`, `TextArea`, `Select`
and `RadioGroup` take)

## Web APIs (`vscode-svelte/web`)

What VS Code can do is under the web's own API: a web standard where one fits (`IdleDetector`, `navigator.setAppBadge`),
else `chrome.*`. Everything else is VS Code's own, as `vscode`

```ts
import { defineBackground } from "vscode-svelte/entrypoints";
import { createWeb } from "vscode-svelte/web";

export default defineBackground({
  main(context) {
    const { chrome, navigator } = createWeb({ context });
    chrome.alarms.onAlarm.addListener(({ name }) => void navigator.clipboard.writeText(name));
  }
});
```

Options: `downloads.location` (`downloads` or `workspace`), `action`, `commands`, `sidePanel.viewId`,
`identity.provider`. Listeners end with `context.subscriptions`; alarms, running downloads and session data survive hot
swaps

In pages (`vscode-svelte/web/page`): the host calls `serveWebview({ webview, allow })`, the page `connectWeb()`. It
also exports the enums VS Code answers with: `ColorThemeKind`, `ConfigurationTarget`, `FileType`, `ProgressLocation`,
`QuickPickItemKind`, `UIKind`.
`allow` takes `storageKeys`, `downloadOrigins`, `notifications`, `openFilePicker`, `saveFilePicker` and `open`; all are
refused by default

Types: `WebOptions`, `WebAllowance`, `DevicePageOptions` (`page`, `allow?`), `PageHost` (what `connectHost()` returns:
`postMessage`, `onMessage`); downloads `DownloadItem`, `DownloadOptions`, `DownloadQuery`, `DownloadDelta`,
`DownloadState`, `DownloadLocation`, `FilenameConflictAction`, `InterruptReason`; `Alarm`, `AlarmCreateInfo`,
`NotificationOptions`, `InstalledDetails`, `OnInstalledReason`, `MessageSender`, `UserIdleState`; storage `StorageAreaName`,
`StorageChange`, `StorageChanges`

No counterpart, so absent: cookies, web request rules, scripting and content scripts, permissions, context menus made
at runtime.

### Device APIs

Webviews are refused the camera, microphone, location and devices. VS Code's integrated browser grants them, so a page
that needs one is a device page: the same `entrypoints/<page>/main.ts`, shown there

```ts
const web = createWeb({ context });
const camera = await web.devicePage({ page: "camera", allow: [DeviceFeature.CAMERA] });
camera.webview.onDidReceiveMessage(message => console.log(message));
context.subscriptions.push(vscode.commands.registerCommand("my.camera", () => camera.show({ isBeside: true })));
```

In the page the standard APIs are the browser's own (`navigator.mediaDevices.getUserMedia`, `navigator.geolocation`,
`navigator.usb`, `navigator.serial`, `navigator.hid`, `navigator.bluetooth`, `navigator.clipboard.readText`).
`connectHost()` of `vscode-svelte/web/page` is the way to the host (`connectWeb()` works too, with
`serveWebview({ webview: camera.webview, allow })`)

- `allow` takes `DeviceFeature` values; a feature left out is refused to the page. For a camera or microphone left out,
  VS Code may still ask, but the page is refused whatever the answer
- VS Code asks the user for the camera, microphone, location and clipboard, remembered per page address, and shows its
  chooser for each device. A question left unanswered for 30 seconds is refused
- The page's address is a secret path on `127.0.0.1`, new after each start of the extension host, so VS Code asks again.
  It survives hot swaps, and the open page keeps its streams. A changed `allow` applies when the page is next loaded
- A `MediaStream` or device stays in the page: send the host what it needs as messages
- No screen or window capture, MIDI or sensors. VS Code's theme variables are not set there
- Needs the desktop app's integrated browser

## The latest JavaScript (`vscode-svelte/es`)

VS Code runs an extension on the V8 it was built with, and a remote window's on that of a plain Node, which is older:
VS Code 1.105 has the V8 of Chrome 138, its remote server that of Chrome 124. Write the newest JavaScript all the same:

- `build` looks at each finished bundle (hosts, pages and their workers, servers, renderers, previews) and adds what its
  code uses and the oldest engine of `engines.vscode` lacks. A bundle that needs nothing stays as it was. One line says
  what was added and which VS Code needs it: `Polyfills added for what lacks them: RegExp.escape (remote windows before
  1.123.0)`. The web extension host's bundle gets it for Firefox and Safari too, where vscode.dev may be open.
- An iterator's `join` and `includes` are called as an array's are. A bundle with such a call gets them, about 2 KB, as
  soon as its code has an iterator that lives on: any generator function, or `{#each rows.entries()}`.
- `dev` has it there before any module of the extension runs, in the Node host, the web host and the pages. A page's
  worker gets what it uses, as in a build.
- What needs the engine's own language data cannot be added: `Intl.DurationFormat` and the `get…` methods of
  `Intl.Locale`. A build warns of a use of these, with the file and the first VS Code version that has them.

With `polyfills: false` in `vscode-svelte.config.ts` neither `dev` nor `build` adds any, and a build warns of each use in
that way instead. Under `dev`, what the window's host was given before, also by another extension, stays until it closes.

What an engine has is never replaced. This is what is added:

| Where                 | What is added                                                                                                                  |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `Map`, `WeakMap`      | `getOrInsert`, `getOrInsertComputed`                                                                                           |
| `Iterator`            | `concat`, `zip`, `zipKeyed`; of its instances `join`, `includes`, `chunks`, `windows`                                          |
| `Math`                | `sumPrecise`, `f16round`                                                                                                       |
| `DataView`            | `getFloat16`, `setFloat16`                                                                                                     |
| `Uint8Array`          | `fromBase64`, `fromHex`; of its instances `setFromBase64`, `setFromHex`, `toBase64`, `toHex`                                   |
| `RegExp`, `Promise`   | `escape`; `try`                                                                                                                |
| `Error`, `Atomics`    | `isError`; `pause`                                                                                                             |
| Disposal of resources | `Symbol.dispose`, `Symbol.asyncDispose` and iterators under them; `DisposableStack`, `AsyncDisposableStack`, `SuppressedError` |
| `Temporal`            | All of it, and `Date.prototype.toTemporalInstant`                                                                              |
| `Float16Array`        | All of it                                                                                                                      |

`Temporal` (70 KB) and `Float16Array` (11 KB) are large, and a host shares its globals with every other extension. So
there, and in workers, renderers and previews, the code that names one of them gets it, and no global is made:
`globalThis.Temporal` stays `undefined`. `Intl.DateTimeFormat` is such a global too, so where `Temporal` is a polyfill it
takes none of these objects: write `date.toLocaleString(locale, options)`. In a page `Temporal` is a global that `Intl`
formats, in a file of its own that each page with the name loads, whatever the window has.

A build sees names, so one that is put together at run time (`Math[name]`) is missed. `import "vscode-svelte/es";`, before
any other import of an entrypoint or a page, adds all of the above but the large two, whatever the code uses: 18 KB, 7 KB
compressed. It counts for that page alone, as each one has globals of its own.

Its types tell TypeScript 5.9, 6.0 and 7.1 what each of them does not declare yet: all of the above, `JSON.rawJSON`, for
5.9 `Temporal`, and a text file imported as text (`import note from "./note.md" with { type: "text" }`: `*.txt`,
`*.md`, `*.html`, `*.sql`, `*.yaml` and the like). For the types alone, without the import, list it in `tsconfig.json`:
`"types": ["node", "vscode", "vscode-svelte/es"]`; beside `vite/client` that needs `skipLibCheck`, since both declare
`*.txt`. TypeScript goes by the name of a file only, so a `.ts`, `.js`, `.css` or `.json` that is imported as text
keeps its own type: in a page, `?raw` is typed as text by `vite/client`.

## Localization (`vscode-svelte/i18n`)

chrome.i18n over `_locales/<locale>/messages.json` (`{ key: { message, description, placeholders } }`); the manifest names `"default_locale"`.

| Import                       | Holds                                                                                                                                                                             |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `vscode-svelte/i18n`         | `defineI18n({ catalogs, defaultLocale, getLocale?, getAcceptLanguages?, extensionId? })` returns `{ getMessage, getUILanguage, getAcceptLanguages }`; `i18n.detectLanguage(text)` |
| `vscode-svelte/i18n/host`    | `vscodeLocale()` (pass as `getLocale`), `shareUiLanguage(webview)`                                                                                                                |
| `vscode-svelte/i18n/page`    | `pageLocale()` (pass as `getLocale` in a page), `onUiLanguage(callback)`                                                                                                          |
| `vscode-svelte/i18n/catalog` | build side; see below                                                                                                                                                             |

Types: `Catalog` (a locale's `messages.json`) and `MessageEntry`. `vscode-svelte/i18n/catalog` has `i18nProblems(root)`
(`I18nProblem[]`: `locale`, `key`, `reason`), `syncManifestTranslations(root)` (returns the files written),
`readCatalogs(root)`, `readDefaultLocale(manifest)`, `toNlsReferences(manifest)` and `LOCALES_FOLDER`. The first two run
`vscode-dev`, so they need Rust

The locale is VS Code's display language (`env.language`); a missing message falls back per message to the default
locale. A webview's layout and motion are plain browser CSS (`transition`, `animation`, `@keyframes`, Svelte's
`transition:` and `svelte/motion`), so nothing measures or animates in JS

- `getMessage(name, substitutions?)`: string or string[]; `$name$`, `$1..$9`, `$$`; `""` for a missing key; fallback `xx_YY` -> `xx` -> default; predefined `@@ui_locale`, `@@bidi_dir`, `@@bidi_reversed_dir`, `@@bidi_start_edge`, `@@bidi_end_edge`, `@@extension_id`. Import the JSON files, so a key outside the default catalog fails `tsc`
- Names are matched without case, a `$0` or a `$name` with no closing `$` stays as written, a placeholder the entry does not declare is empty, more than nine substitutions give `""`, and `getUILanguage()` and `getAcceptLanguages()` are BCP 47 tags (`en-US`) while `@@ui_locale` is `en_US`; `src/i18n/conformance/conformance.cases.ts` is the same file in `intellij-svelte` and `winui-svelte`, each run over its own `chrome.i18n`
- Manifest strings: write `__MSG_key__` in `package.json`; `vscode-svelte build` writes `package.nls.json` and `package.nls.<locale>.json` from the keys it refers to and rewrites the reference as `%key%`, which VS Code resolves
- `build` fails on a key a locale lacks or has beyond the default's, differing placeholders, a reference without a key, or a default key nothing uses (manifest references and `getMessage("key")` literals count)
- Pages bundle their catalogs; the host tells the display language with `shareUiLanguage`, the page re-renders in `onUiLanguage`
- `dev`: catalogs are imported modules, so a page edit applies by Vite; `build` writes `package.nls*.json`, whose texts `dev` applies live; the display language is VS Code's and takes a window reload

## The VS Code API tables (`vscode-svelte/api`)

Every member of the `vscode` module (stable, and proposed with its proposal named), as data generated from
`@types/vscode`: `allApiTables()` returns a list (`NAMESPACE_TABLES` and `TOP_LEVEL_TABLES` are its two halves; a page that reads only the namespaces imports the first) of `NamespaceTable` (`namespace`, `members`), each `Member` has `name`,
`kind` (`Kind`: function, event, value, class, enum, interface, type), `decision` (`Decision`: `web` over `chrome` over
`vscode` as is), and optionally `parity`, `handle` and `proposal`. `DECISIONS` is the decision table
(`decisions.json`); `TOP_LEVEL` names the namespace of classes, enums, interfaces and types. The zod schemas
(`DecisionEntry` is its type; `decisionSchema`, `kindSchema`, `decisionEntrySchema`, `memberSchema`, `namespaceTableSchema`) and guards
(`isDecisionEntry`, `isMember`, `isNamespaceTable`) check the same shapes; `createPresenceGuard(member)` is a guard for
"this object has the member", for a member a newer VS Code adds. The shapes come from the Rust model, never edit the
generated files: `bun run gen:api` rewrites them.

## The rest of the VS Code API in a page (`vscode-svelte/vscode`)

`createApi(scope?)` answers a `PageApi`: every namespace of the tables above, with the names and types of the host's,
so `api.window.activeTextEditor.get()` and `api.window.onDidChangeActiveTextEditor(listener)` read as in an extension
host. The host answers what its `allow.api` names (`ApiAllowance`: whole `namespaces`, or single `members`); everything
else is refused with a reason. Values cross as data (`UriDto`, `PositionDto`, `RangeDto`, `SelectionDto`,
`LocationDto`, `HandleDto`); a live object (a status bar item) crosses as a `Handle`, tied to its `ApiScope`: `createScope()` for a
component, `pageScope()` for the page, and `scope.dispose()` in `onDestroy` ends its events and handles. A `Wire` is the
data form of a type, `Arg` what a member takes, `EventMember` and `ValueMember` the two kinds that are not calls,
`PageDisposable` what an event returns. `createCaller(scope)` is the untyped `MemberCaller` underneath.
`createPort(scope?)` is a `PagePort`: `call(member, args?)` and `subscribe(member, listener)` by path
(`env.clipboard.readText`), answered by the scoped `vscode-svelte/window` bridge where that has the member and by the
generic api otherwise. The parity layers and the stores are built on it.

What the generic api never reaches: `authentication`, `tasks` and `debug`; any member with `terminal` or `secret` in its
name; `register*` members (they need code); and what `vscode-svelte/window` scopes with a list of its own (commands,
settings, files, clipboard). Why: a page is a document that loads content, so it gets no token, no process and no
secret, and what it can write is named by the extension. Files and documents (`workspace.openTextDocument`, ...) and
every proposed member are opened one by one, by `members`. A proposed member is in the types only while its
proposal is in the tables, and `vscode-dev check manifest` warns of an `enabledApiProposals` entry the tables do not
know.

```ts
// entrypoints/panel/index.ts (host module): what the page may reach
import { showPage } from "vscode-svelte/webview";

showPage({
  webview,
  allow: {
    api: { namespaces: ["languages", "window"], members: ["workspace.findFiles"] },
    files: ["docs"],
    writableFiles: ["docs"],
    fetchOrigins: ["https://api.example.com"]
  }
});
```

```svelte
<!-- components/Diagnostics.svelte -->
<script lang="ts">
  import { onDestroy } from "svelte";
  import { createApi, createScope } from "vscode-svelte/vscode";

  const scope = createScope();
  onDestroy(() => scope.dispose());
  const api = createApi(scope);
  api.window.onDidChangeActiveTextEditor(editor => console.log(editor));
</script>
```

`allow.writableFiles` also scopes `workspace.fs.createDirectory`, `delete` (to the trash), `rename` and `copy` of the
window bridge, both ends of a move, never the workspace folder itself and never through a link. `allow.fetchOrigins`
names the origins the host fetches for a page the browser's CORS stops (`fetch`, up to 5 MiB, 30 seconds, no redirect
out of the origins).

### Rune stores (`vscode-svelte/components/api`)

Reactive VS Code state for Svelte 5: `activeTextEditor`, `visibleTextEditors`, `workspaceFolders`, `diagnostics`,
`configuration`, `authSession` (refused by the host, so it reports why) and `activeColorTheme`, each read in a
`$derived` or the template and updated by its event. `fromEvent` builds one from any event member (`EventRead`,
`EventValue`, `FromEventOptions`, `StoreOptions`); the request types are `ConfigurationRequest`, `ConfigurationKey`,
`DiagnosticsRequest` and `SessionRequest`, the shapes `TextEditorInfo`, `WorkspaceFolderInfo`, `DiagnosticInfo`,
`SessionInfo` and `ColorThemeInfo`; `Member` names a member's path. Stores talk to an `ApiPort`
(`call({ member, args })`, `subscribe({ event, listener })`, `PortCall`, `PortSubscription`, `Unsubscribe`): call
`connectApiPort(scope?)` once in the page's entry (`entrypoints/panel/main.ts`), which installs the page client through
`toApiPort(port: PathPort)`; `setApiPort(port)` and `getApiPort()` are the seam for tests and other transports.

```ts
// entrypoints/panel/main.ts
import { connectApiPort } from "vscode-svelte/components/api";

connectApiPort();
```

## Web platform parity (`vscode-svelte/web/parity`)

The web APIs a webview lacks or blocks, installed on the page's globals where asked and answered by the host within its
`allow`. Nothing is installed by default; each `ParityApi` is opt-in, and the precedence is web over chrome over
`vscode` as is. `connectParity({ apis, options?, scope? })` installs them over the page's `createPort()` and answers
what removes them; `installParity({ scope, port, apis, options })` takes any `ParityPort` (`call(member, args)`,
`subscribe(member, listener)`) and `ParityScope`/`ParityOptions` its shapes. Import a single installer to keep the rest
out of a bundle: `installClipboard` (`ClipboardMode`, `createClipboard`), `installOpen`, `installPickers`
(`createParityPickers`, `createFiles`), `installConfirmAsync` (`createConfirmAsync`), `installLanguage`
(`toLanguageTag`), `installColorScheme` (`themeMatches`), `installWindowState` and `installRelayFetch`
(`createRelayFetch`, which tries the page's `fetch` first and goes through the host on a CORS failure). Adapters:
`createTokenSource`, `tokenOfSignal` and `signalOfToken` between `CancellationToken` and `AbortSignal`, `toDisposable`
and `withSymbolDispose` (`Disposable`) for `using`, `asEventTarget` (`VscodeEvent`) for an event. `ParityMember` lists
every host member the layer calls, the one list the host's allowance is checked against; `Uninstall` is what an installer
returns. Clipboard needs `env.clipboard.readText` and `writeText` named individually in `allow.methods`.

```ts
// entrypoints/panel/main.ts
import { connectParity, ParityApi } from "vscode-svelte/web/parity";

await connectParity({ apis: [ParityApi.CLIPBOARD, ParityApi.OPEN, ParityApi.COLOR_SCHEME] });
```

## `chrome.*` over VS Code (`vscode-svelte/chrome`)

Host side, in a host module: `createChrome({ context, i18n? })` (`ChromeOptions`, `ChromeI18nOptions`) answers a
`HostChrome` (the web layer's namespaces plus `chrome.i18n`); `serveChromePage({ chrome, webview, allow })` lets a page
call what a `ChromeAllowance` names (`storageKeys`, `alarms`). Page side, `vscode-svelte/chrome/page`:
`connectChrome({ id, extensionUrl, i18n? })` (`PageChromeOptions`) answers `{ chrome, dispose }`. Types come from
`@types/chrome`, an optional peer dependency: install it to type a page's `chrome`. A page cannot register a command
(`chrome.commands`): VS Code has no way to push one in, so it is `vscode` only and the host registers it.

```ts
// entrypoints/panel/index.ts (host module)
import { createChrome, serveChromePage } from "vscode-svelte/chrome";

const chrome = createChrome({ context });
serveChromePage({ chrome, webview, allow: { storageKeys: ["theme"], alarms: true } });
```

```ts
// entrypoints/panel/main.ts (page)
import { connectChrome } from "vscode-svelte/chrome/page";

const { chrome } = connectChrome({ id: "my.ext", extensionUrl });
await chrome.storage.local.set({ theme: "dark" });
```

### Lifecycle and management

`chrome.runtime` and `chrome.management` follow Chrome's names, over what VS Code has:

- `runtime.onSuspend` runs once, when the extension really stops (`deactivate`), before its entrypoints deactivate and
  its subscriptions are disposed. A dev hot swap does not fire it. A listener may return a promise, which is awaited up to
  1.5 s in all, since VS Code gives `deactivate` about 5 s
- `runtime.setUninstallURL(url)` takes an `http` or `https` URL (`""` forgets it; anything else rejects, naming `http or
  https`) and keeps it in `uninstall-url.json` of the global storage folder. To have it opened, add
  `"vscode:uninstall": "node ./out/uninstall-url.cjs"` to `scripts`: `vscode-svelte build` then writes that file. VS Code
  runs the script only at its next start after the uninstall, with no VS Code API, so it looks for the file under the user
  data of VS Code, VS Code Insiders and VSCodium (and `VSCODE_PORTABLE`): a custom `--user-data-dir` is not found
- `management.getAll()` and `get(id)` read `extensions.all`, so only enabled extensions; `get` rejects for an id that is
  not there. An `ExtensionInfo` has `id`, `name`, `version`, `description`, `enabled`, `installType` (`normal`,
  `development` for the extension under development, `other` for a built-in one) and `vendor` (the publisher)
- `management.onInstalled`, `onUninstalled`, `onEnabled` and `onDisabled` come from comparing `extensions.all` on each
  `extensions.onDidChange`, and only while one has a listener. A disabled extension just leaves the list, so one that
  left is `onUninstalled` when its folder is gone and `onDisabled` when it is still there; VS Code can delete a folder
  late, so an uninstall may be reported as a disable. An extension that was disabled before the first listener and is
  enabled later is reported as `onInstalled`, as it was never seen

A project keeps its layout (`entrypoints/`, `components/`, `utils/`, the `@/` alias); none of this needs a file of its own
beyond `vscode-svelte.config.ts`, and each installer is called from the project's own entrypoints.

## Command line

| Command                | Options                                                                                           | Does                                                        |
| ---------------------- | ------------------------------------------------------------------------------------------------- | ----------------------------------------------------------- |
| `vscode-svelte test`   | `--tests <file>`, `--vscode-version <version>`, `--workspace <folder>`, `--web`, `-- <arguments>` | Builds, then runs the tests in an isolated VS Code          |
| `vscode-svelte zip`    | `-- <vsce package arguments>`                                                                     | Builds, then runs `vsce package --no-dependencies`          |
| `vscode-svelte submit` | `--registry <marketplace\|openvsx\|both>`, `--target <target>...`, `<vsce publish arguments>`     | Builds, then publishes with `vsce` and, by registry, `ovsx` |

### Publishing

- `publish` builds once, then packages one VSIX per `--target` (none: for this machine) and publishes each to the
  `--registry`: `marketplace` (default, `vsce publish`), `openvsx` (`ovsx publish`) or `both` (the Marketplace first)
- `--target win32-x64 linux-x64 web` lists targets after one flag; `web` is a web-only VSIX. The `package` command takes
  `--target` as `vsce package` does
- Open VSX's token is read by `ovsx` from the `OVSX_PAT` environment variable; `publish` stops before packaging when it
  is missing, and never reads or logs it. The Marketplace authenticates as `vsce` does
- `vscode-dev plan publish` decides the runs and their order; Node only spawns them. See
  [docs/guide/publishing.md](docs/guide/publishing.md)

`test` runs `test/index.cjs`, else `test/index.ts` (compiled), which exports `run()`; `extensionDependencies` are
installed first, and what follows `--` goes to the runner. With a `.vscode-test.*` file and no `--tests` it runs
`@vscode/test-cli`, and with `--web` it runs `@vscode/test-web`; install the one you use.

## File-name entrypoints

- `*.renderer.ts`: exports `activate(context)`, as VS Code's notebook renderer API defines it
- `*.preview.ts`: a script of the Markdown preview. Optional `export function dispose(): void`, called by `dev` before a
  new version runs
- `*.server.ts`, `*.worker.ts`: plain Node programs; no exports needed
- `*.tsplugin.ts`: a TypeScript server plugin, below

## TypeScript server plugins (`vscode-svelte/typescript-plugin`)

`entrypoints/<name>.tsplugin.ts` default-exports `defineTypeScriptPlugin`; `<name>` is the plugin's name, which tsserver
shares with every extension, so make it specific

```ts
export default defineTypeScriptPlugin({
  languages: ["svelte"], // optional, with `enableForWorkspaceTypeScriptVersions` and `configNamespace`
  create: ({ info, typescript }) => ({
    getQuickInfoAtPosition: (...parameters) => info.languageService.getQuickInfoAtPosition(...parameters)
  })
});
```

- A `TypeScriptPlugin`'s `create` takes a `TypeScriptPluginContext` and returns the methods of the language service it
  replaces; also `getExternalFiles` and `onConfigurationChanged`
- Import `typescript` for types only; use the one `create` is given
- `build` writes `node_modules/<name>/` and `contributes.typescriptServerPlugins`
- Package with `vscode-svelte zip` (or `publish`): `vsce` alone leaves `node_modules` out, so these add the plugin
- `dev` swaps an edit into the running tsserver: what `create` changed on `info.languageServiceHost` (its methods, and
  flags it set to `true`) is put back, then `create` runs again
- Under `dev` the plugins sit behind one proxy plugin, so adding, removing or changing one does not restart tsserver,
  except for the first one. `configurePlugin` by the plugin's name, from the extension's own code, reaches it there. A
  plugin with a `configNamespace` stays under its own name, and adding or removing one restarts tsserver

## The manifest

`package.json` is a committed file, hand-written but for what entrypoints declare; `build` and `dev` check what they can
read from it

- A `main` ending in `.mjs` makes `build` write the Node host's bundle as an ES module, from VS Code 1.100; `browser`
  stays CommonJS ([ES module extensions](docs/guide/extension-kinds.md))
- Files named by `snippets`, `grammars`, `themes`, `iconThemes`, `productIconThemes` and walkthrough media must exist
  (an error stops `build`); `extensionKind` is `ui`, `workspace` or `web`; `enabledApiProposals` are names (the Marketplace
  refuses such an extension); `capabilities.untrustedWorkspaces` needs a `description` unless it is `true`
- While `dev` runs, the output channel says once what a registration lacks: its contribution, or an activation event
  VS Code does not generate (`onUri`, `onFileSystem:<scheme>`, `onNotebook:<type>`, `onTerminalProfile:<id>`,
  `onLanguageModelTool:<name>`, `onWebviewPanel:<viewType>`), and menus or keybindings that run an own command nobody provides
- `"browser": "./out/web.cjs"` is the web extension host's entry ([Web extensions](#web-extensions))
- `dev` swaps every contribution, and the files it names, without a reload: they live in companion extensions without
  code, which VS Code adds and removes while it runs ([Contributions](docs/guide/manifest.md)). The installed copy itself holds only
  `markdown.markdownItPlugins` and `chatSessions`; `context.extension.packageJSON.contributes` is the source's (without
  `typescriptServerPlugins`, with `markdown.markdownItPlugins` always), as is that of `extensions.getExtension(ownId)`;
  `context.extensionMode` is `Development`
- Other keys apply live where VS Code allows, and `dev` says in one line what does not ([Manifest](docs/guide/manifest.md)). The limits:
  a remote window keeps the extension host VS Code picked by `extensionKind` when it added the extension; your code can call a new
  proposed API at once, while a contribution VS Code gates on one needs it started with `--enable-proposed-api`; the window's own copy of the manifest (Running Extensions, the trust
  banner) stays until a window reload; with `lazyActivation`, changed events add an extension that no window has activated anew; a new `name` or
  `publisher` installs another extension that takes over with the old one's global state and storage folders, and the open
  workspace's state, but without its secrets (settings are kept by their own names)

## Web extensions

`"browser": "./out/web.cjs"` in `package.json` makes `build` write the bundle VS Code runs in its web worker extension
host (vscode.dev, github.dev, Codespaces in the browser), as `examples/host-only` does. It requires only `vscode`.

- Under `"type": "module"` the entry is a `.cjs` file: the host takes a `.js` one for an ES module, which it cannot run.
  It fetches `web.cjs.js`, so the same bundle is written under that name too
- A web worker has no Node builtins. `events`, `path` and `path/posix` are answered by shims of Node's own
  `EventEmitter` and POSIX `path` that ship with vscode-svelte; `build` stops at an import of any other and names the importing module. An installed package of the same name
  is bundled in its place
- A failing import names the importing module and offers two ways out: move the code to `<name>.node.ts` with a
  `<name>.web.ts` fallback, or replace the builtin (`vscode.workspace.fs`, `fetch`, a browser package of the same name)
- A web bundle never holds a `<name>.node.ts` entrypoint or what only it imports. `build` warns when `browser` is set
  while the Node bundle ships platform-specific packages, and `check` when `capabilities.virtualWorkspaces` is absent
- `vscode-svelte/web` works there, except `chrome.downloads` (VS Code gives no Downloads folder) and `devicePage` (a web
  worker cannot listen on a port): each throws saying so

### Developing one

`vscode-svelte dev --web` stages the extension in `vscode-svelte-web/<publisher>.<name>` of the extensions folder (the
manifest without its contributions, the files it names, and companions that hold the contributions), and prints that
folder. It writes a loader to the staged `browser`, then serves the extension from a loopback address. Run it in a
web worker extension host with VS Code's own flags:

```sh
code --extensionDevelopmentPath=<staged folder> --extensionDevelopmentKind=web
```

Host entrypoints swap with no reload by the same generations as on the desktop, and webview pages hot swap. So does
vscode-svelte's web runtime: `browser` holds only a bootstrap, which fetches the runtime from the dev server and hands
what runs to the new one (an edit of the bootstrap itself is pending until you reload).

- A request in flight during a swap is handed to the new generation that asks it again (same method, URL, headers and
  body, or `init.identity`), not sent again; the retired generation's abort leaves it running. Not a stream body or one
  over 8 MiB
- What code registers after an `await` belongs to its entrypoint, also from modules several entrypoints share: the dev
  server carries the scope over each `await`, `for await` and disposal. After a `yield`, a generator runs in the scope
  of whoever called `next()`, as in Node; the `finally` that `return()` runs in an async generator, the `catch` that
  `throw()` runs, and what follows its `yield*`, are in the scope of an earlier caller

Not there, as `dev --web` says when it starts:

- Contributions and their `package.nls` translations swap live, but this host cannot see the companions, so the swap
  is not verified, and only the default profile is covered. Other manifest edits are pending until you reload
- An import of any Node builtin but `events` and `path` fails with its name, and the running version stays
- Each dependency is bundled alone, so two that share a third get a copy each
- A stack trace names the source file but the line of the compiled code, whose source map leads to the source's
- Debug adapter executables and servers cannot run in a web extension host at all; only inline adapters

`<name>.worker.ts` and `<name>.server.ts` are bundled as one script for a web worker, under `dev --web` or when the
manifest has `browser` and no `main`. VS Code serves it as a script only under its `.js` copy:

```ts
new Worker(vscode.Uri.joinPath(context.extensionUri, "out/workers/echo.cjs.js").toString(true));
```

A changed one restarts every entrypoint. TypeScript server plugins swap as on the desktop (verified in desktop VS Code
running the web extension host, not in a browser-hosted VS Code).

### From another machine

Both dev servers listen on `127.0.0.1` alone, and there is no option to expose them: the bridge asks its secret token on
every route, but the pages' server asks none, so it must only be reached through a tunnel that authenticates and
encrypts. `dev --web` prints the command:

```sh
ssh -L <bridge port>:127.0.0.1:<bridge port> -L <pages port>:127.0.0.1:<pages port> <dev machine>
```

## Accessibility

The contract of `vscode-svelte/components` and of any page built on it (VS Code's webview guidelines ask for keyboard
navigation, ARIA labels, contrast and themeable elements)

- Every control is named: text, `label` (required by `IconButton`; also on `Button`, `Link`, `MenuItem`), or the `label` of the fields, groups, menus, tabs and progress controls. The name leaves out the role
- `description` is extra words after the name; a field's `error` is an alert and `aria-invalid` is set
- Status and chat text that changes goes in a `<LiveRegion role="status" | "log" | "alert">` mounted before its content
- State is on the element: `aria-expanded` and `aria-controls` on a `Menu`'s button, `aria-selected` on the one tab
  that controls the panel, `aria-checked` on a menu item choice
- Focus is always visible (`:focus-visible`, `focusBorder`); a popup (`Menu`) takes focus in, closes on Escape and
  Tab, and gives focus back to its button; do not add `tabindex` above 0
- Colors come from `--vscode-*` variables, which VS Code's high contrast themes set; do not hard-code colors, and do
  not carry meaning in color alone (give a status an icon or text)
- Motion stops under `prefers-reduced-motion`; a page's own animation should too
- A new component needs a sample in `src/testing/components/accessibility.test.ts`, or the test fails

## Rules

- Register everything in `activate` and push it to `context.subscriptions`: a swap disposes it and activates anew
- A swap also ends the entrypoint's timers (`setTimeout`, `setInterval`, `setImmediate` by bare name or from
  `node:timers`) and the context keys it set and the next version did not. What a custom document's or a pseudoterminal's own methods start stays with it instead. One a module starts at its first evaluation lasts until that module is edited. Dispose of
  everything else yourself: child processes (they keep running, so one can be handed over), `globalThis.setTimeout`, what `node_modules` or `require` start, sockets, servers, watchers,
  workers, `process.on` listeners
- A file the host reads from the extension's folder goes in `public/`, `assets/`, `icons/`, `media/`, `resources/` or
  `templates/` (or any folder the VSIX has): `dev` copies it in and restarts the entrypoints that name it
- A dependency's `vscode`, whether it `require`s or `import`s it, is the live one
- Anything held only in a host module is lost in a swap (a page's rune module keeps its `$state`). Keep it with `swapMemory`, `workspaceState` or a custom document
- Validate every message on the receiving side; both directions carry untyped data
- A page calls `getWebviewApi()` or `linkToHost`, never `acquireVsCodeApi()`
- After `onHostSwap`, a page asks the host for its state again
- Keep page state that must survive a component edit in a `.svelte.ts` module
- Entrypoints may not depend on each other's activation order
- Hand-write in `package.json` only the contributions and `activationEvents` no entrypoint can declare; `dev` applies
  manifest edits live ([The manifest](#the-manifest))
- `dev` answers `vscode.l10n` (`t`, `bundle`, `uri`) from the source `l10n` bundle in a display language other than
  English, and an edit of it starts the entrypoints anew. `uri` names the source file
- Never add a window reload or an extension host restart: what cannot swap stays pending for the user
- Do not write a build script or an extension entry module; `build` discovers the entrypoints
- Use Bun (`bun.lock`). Type-check with the example's `check` script; Vite does not type-check

## Pitfalls

- Two extensions developed at once need different `port` values
- `import.meta.hot` is not available in `dev --web`'s host modules
- A webview under `dev` runs a script of `dev`'s ahead of the page's, always has scripts and forms (held back where the
  code leaves them off) and, as a custom editor, a find widget and more than one editor for each document
- The development page allows any network source and warns of one `csp` does not declare, which the build blocks
- A tree view the manifest does not contribute yet (the code was swapped in first) is not asked of VS Code, which
  would only show "No view is registered with id": it stands by, hidden, and the entrypoint runs again once the view
  is contributed
- A comment thread asked for again after its controller's `options` (the reply box's prompt and placeholder) changed is
  made anew, as VS Code reads them only as it draws the thread; a reply being typed there is lost
- A tree view whose contribution is swapped is created anew: a reference kept to the earlier `TreeView` is disposed
- A new dependency applies only while `dev` runs

## The native programs

Built with `cargo` from `tooling/` when missing. In a linked checkout `vscode-svelte dev` first builds them, so none is
older than its sources, and stops if it cannot; `build` does not, so there run
`cargo build --release --manifest-path tooling/Cargo.toml --target-dir tooling/target`. `vscode-hot` refuses a loader
that speaks another protocol version

| Program        | What it does                                        | Variable naming another binary |
| -------------- | --------------------------------------------------- | ------------------------------ |
| `vscode-dev`   | The dev loop, installing the loader, and the checks | `VSCODE_SVELTE_DEV`            |
| `vscode-hot`   | Serves the host modules, and watches their settings | `VSCODE_SVELTE_HOT`            |
| `vscode-web`   | Serves the webview pages                            | `VSCODE_SVELTE_WEB_HOT`        |
| `vscode-relay` | Owns the host modules' web requests in `dev`        | `VSCODE_SVELTE_RELAY`          |

- `vscode-dev [--extensions-dir <folder>]` develops the extension in the current folder; `start <example or folder>` sets
  it up first; `install` points the installed copy at the sources once
- `vscode-dev check manifest` and `check i18n` print JSON: `[{ severity, message }]`, and
  `{ problems: [{ locale, key, reason }], references: [key] }`. `build` runs both
- `VSCODE_SVELTE_NODE` names the Node that `vscode-dev` runs its JavaScript tasks on (`node`)

## The hot swap matrix

`bun run matrix [--only <pattern>] [--out <file>]` (Windows; needs `../ext-dev-server`) is opt-in, not part of
`bun run test`: one change of each kind in a real VS Code on a private desktop (`scripts/hot-matrix/`). It edits
`src/runtime` and `tooling/crates/vscode-dev/src/main.rs` for its framework cases and puts their bytes back

## The dev server

`dev` serves the host modules with `vscode-hot` (`tooling/crates/vscode-hot`), which is `hot-core` of the
`intellij-svelte` repository checked out beside this one. `install` and `dev` build it with `cargo` when it is missing
(`bun run dev` at the root keeps it current); `VSCODE_SVELTE_HOT` names a binary built elsewhere. Webview pages are
served by `vscode-web` (`web-hot` of the same repository, `tooling/PROTOCOL.md` there; `VSCODE_SVELTE_WEB_HOT`), which
never reloads an open page. Vite only builds, and runs the pages' plugins for `vscode-web`. What differs from the build:

- Of a pages' Vite config, `resolve.alias` (strings), `define`, `dedupe`, `tsconfigPaths`, `plugins`, `css`,
  `assetsInclude`, `worker` and `build` are honoured, and any other key is refused naming it. Svelte plugin options are
  not read: put them in `svelte.config.js` (`.ts`, `.mjs`, `.mts`) beside `package.json`, which `build` reads too. One in
  `entrypoints/` stops the build, and a `configFile` given to `svelte()` is relative to the extension folder
- `vscode-web` compiles Svelte, TypeScript, TSX, JSON, CSS, CSS modules, Sass and MDX, and serves installed packages
  file by file (`CommonJS` ones bundled, their named imports kept), so an edit inside one swaps in. Every other file
  goes through the config in a Node process of its own: its plugins' `resolveId`, `load` and `transform`, then Vite's
  preprocessors and PostCSS (Less, Stylus, PostCSS configs, Tailwind, UnoCSS), `?inline`, `?init`, and `?worker` or
  `?sharedworker`, bundled and started from a `blob:` URL. With a plugin in the config, TypeScript and JavaScript
  sources go through it too
- A virtual module is imported from a script, not from a `<script>` of a component. A virtual stylesheet such as
  UnoCSS's is made anew from every source once one changes
- Component `<style>` blocks go through `svelte.config.js`'s `preprocess` alone: add `vitePreprocess()` for PostCSS there
- `using` and `await using` work in components and `.svelte.ts` modules, in `dev` and `build`, but not at the top level of
  a component's own `<script>`, which both refuse: it would close the resource once the component is set up
  (sveltejs/svelte#16192). Open it in an `$effect` that returns its cleanup, or use it inside a function. `svelte-check`
  and the editor's Svelte extension take and refuse the same once `latestSyntax()` of `vscode-svelte/vite` is among the
  plugins of the pages' Vite config; without it they report `using` in a component without `lang="ts"` and in markup
- A changed `svelte.config.*`, preprocessor partial or tsconfig `paths` swaps into the open pages; an edit of the pages'
  Vite config starts their server anew, which they take without a reload

- `vite.host` is honoured as the pages' config is: `dev` evaluates it in Node and hands `vscode-hot` its
  `resolve.alias` and `define` as plain data (oxc's global defines; bundled page dependencies get them too); a
  key dev cannot honour is refused naming it. An `import.meta.glob` pattern may start with an
  alias
- Plugins of `hostConfigFile` run in `dev` too: a Node process of the loader's, started only for a config with plugins,
  runs their `resolveId`, `load` and `transform` (also `config`, `configResolved`, `buildStart`, `watchChange`) over
  each host module with Vite's plugin container. A file named with `this.addWatchFile` compiles its modules again when
  its contents differ, wherever it is. An edit of the config, or of a file it imports, applies without a window reload
- Also applied: `define` and `resolve.alias` (to absolute paths) that a plugin's `config` adds; `configureServer`, with a
  server of `watcher`, `ws`/`hot`, `environments`, `moduleGraph` and `pluginContainer` (no HTTP, so middleware is never
  asked); `hotUpdate` and `handleHotUpdate` (answering `[]` for every changed file leaves the update to the plugin; any
  other answer updates as usual, and modules cannot be added); `load` and, for `?raw`, `transform` of `?raw`/`?url`
  imports; `buildEnd` and `closeBundle` when the host modules stop
- Not applied, as Vite's own dev server does not either: `moduleParsed`, `emitFile` and the output hooks. Nor any hook
  over a dependency in `node_modules`
- `import.meta.hot` works in host modules: `accept` (own updates and dependencies'), `dispose`, `data`, `invalidate`,
  `on`/`off`/`send` to and from the plugins; `prune` and `decline` do nothing. An accepted update restarts no
  entrypoint, so dispose what the old version registered. Not in `dev --web`
- Host modules import TypeScript, TSX, JavaScript, CommonJS (`.cjs`), JSON, assets (their path on disk, as `?url` gives), `?raw`,
  `?inline` and `?init` (WebAssembly). A worker is a `<name>.worker.ts` entrypoint, not `?worker`
- Under `dev` an edit of a `.cjs` file swaps it, but a second `.cjs` file that the first one `require`s keeps the version
  that ran first until the window reloads: import it from a module. The default import of a `.cjs` file is its
  `module.exports` as a whole, also where `build` takes the `default` of one that sets `__esModule`
- An import takes `with { type: "text" }` or `with { type: "json" }`, for a file of any extension and in an `import()`
  too, computed or not; another type is an error that names the importer. The config file takes both as well. The value
  is the default export, and the only one. `build` reads the attributes where they are written, so
  `import("./query.sql", options)` stops it
- An import of a name that the module does not export fails in `dev` as in `build`, and keeps the running version until
  a save brings the name. Import a type with `import type`
- Node loads dependencies as published and strips no types under `node_modules`, so an installed package that ships
  TypeScript (`vscode-svelte` itself) is compiled from a copy in the temporary folder that a lockfile change refreshes
- So a dependency under `dev` gets the small APIs that an older VS Code lacks, but, unlike in `build`, not `Temporal` or
  `Float16Array`, no syntax that VS Code's Node lacks (`using` before VS Code 1.123 in a remote window), and no file
  imported as text
- Edits are watched in the extension folder, `vscode-svelte/src` and the linked sibling packages the extension's
  `package.json` depends on; a dependency added while `dev` runs is watched after a lockfile or settings change
- The tsconfig chain is followed through `extends` by path and by package (`@scope/pkg/tsconfig.json`, the package's
  `tsconfig` field or its `tsconfig.json`, from the real folder of a linked package), and the folders `paths` lead to
  are watched, a folder that holds the extension included (the server skips `node_modules`, `.git` and `target`)
- A `tsconfig` `paths` target or alias that points outside the extension folder is watched; an edit there applies as
  one inside does
- The config files `pagesConfigFile` and `hostConfigFile` name are watched wherever they are, also when the configuration
  names them after `dev` started; an edit of `hostConfigFile` starts the host modules anew with its aliases and
  defines, without a window reload
- A public file that changes is fetched again by the open pages (elements' URL attributes, inline styles and style
  elements); a script that already holds its bytes keeps them
- After a change of `port`, the server of the old port stays until `dev` ends, so open pages keep taking updates
- The Rust sources of the servers rebuild them, as do `.cargo/config.toml`, `.cargo/config`, `rust-toolchain` and
  `rust-toolchain.toml` of each workspace and of the folders above it up to its repository's root
- `import()` of a computed relative path goes through the server, so what it gives swaps; one of a package, a `file:` URL,
  or a `.node` or `.wasm` file is Node's own
- The host modules start anew when the contents of the extension folder's `tsconfig*.json` or `.env*` differ, or of a
  file its `tsconfig.json` extends
- With `VSCODE_SVELTE_MODULE_FORMAT=native` every replaced module version stays in memory until the extension host ends
- A top-level function is called through a stand-in that reaches its newest version, so one that calls itself overflows
  the stack at less than half the depth it reaches once built
- Stack traces of host modules name the source file, line and column, from the source maps in the code (under
  `dev --web`, the line of the compiled code)

## Video thumbnails (`vscode-svelte/video`)

- Types: `VideoPreview` (what `videoPreview` answers), `VideoPreviewOptions` (`{ at?, size? }`)
- `videoPreview(file, { at?, size? })`, `videoImage` and `videoDocumentation` have the names and shapes of intellij-svelte's
  `web-apis/devices`, so plugin code ports unchanged: `{ image: { png }, thumbnail, width, height, duration?, codec? }`,
  the picture as base64 PNG, and the hover HTML. `file` is an absolute path or a `file:` URL; the kind of file comes from its
  content, never its extension, and a wrong extension is said once
- The system's decoder runs off the extension host's thread (Media Foundation on Windows, `ffmpeg` on the PATH elsewhere;
  none is bundled) and the result is cached until the file changes. A file that is no video, or has no decoder, rejects as
  `NotSupportedError`
- Inside an editor preview's `find`, the helper records the video as the preview's dependency, so an edit of the file draws
  the document again; no `dependsOn` is written by hand. An `EditorPreview` image is `Uri.parse(`data:image/png;base64,${png}`)`;
  a hover needs a `MarkdownString` with `supportHtml`
- The decoding addon ships only with an extension that imports this module; it is `tooling/crates/video-addon`, a thin napi shell over intellij-svelte's `video-preview` crate (one decoder and cache for both). It loads from the file `VSCODE_SVELTE_VIDEO_ADDON` names, else from `video-addon.node` in the package's `bin/<platform>-<arch>/`, which the first command that needs a binary fetches with the dev servers
