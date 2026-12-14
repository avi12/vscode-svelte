# Pages between lines and entrypoints

## Pages between editor lines

`showPageInset` of `vscode-svelte/inset` shows a page between the lines of an editor. It uses VS Code's proposed
[`editorInsets`](https://github.com/microsoft/vscode/issues/85682) API, which VS Code does not plan to finalize, so the
Marketplace does not take such an extension, and the proposal is meant for VS Code Insiders. It returns `undefined`
unless both are set, so show the page somewhere else then

1. `"enabledApiProposals": ["editorInsets"]` in the extension's `package.json`
2. `"enable-proposed-api": ["publisher.name"]` in VS Code's `argv.json` (the command **Preferences: Configure Runtime
   Arguments**), then quit VS Code and start it again

```ts
import { InsetPlacement, showPageInset } from "vscode-svelte/inset";

showPageInset({
  editor,
  lines: editor.selection,
  placement: InsetPlacement.BELOW,
  height: 8,
  extensionUri,
  page: "note"
});
```

`lines` is one zero-based line or a span such as a `Range`, its end line included; `placement` is `"above"` or `"below"`
(`InsetPlacement`). Above line 0 is the top of the file. Under `dev`, an edit of where the page goes takes effect on the
swap: a new inset opens there and the old one closes a few seconds later

`showPageInset` returns one object for the inset's whole life. `inset.update({ lines, placement, height })` puts it
by other lines or gives it another height; what you leave out stays.

`isSticky: true` keeps the page on screen. It sits in its own place while that is visible; once you scroll past it, it is
held at the top of the editor, or at the bottom with two lines left free for the horizontal scroll bar, and it goes back
when you scroll back. The code in `lines` gets the room first: the page gets the lines the editor shows, minus those of
`lines` and a margin of 2, but never less than a third of the editor, and `height` at most. `inset.height` gives the
current one. The page's size is fixed, so lay it out as a column of `height: 100%` whose middle scrolls

### What a move does

VS Code cannot move or resize an inset. So a move (an `update`, or a sticky inset after scrolling rests) loads the page
in a new webview. Until it has drawn, the new one shows a picture of the old page (its HTML and styles), and the old one
closes as soon as that shows. The picture goes when the page calls `removePreview`, or else shortly after the host's
first message. It does not respond to clicks. A sticky inset therefore jumps rather than glides: it scrolls away with the code and reappears at the edge. Scrolling that leaves
its own place on screen loads nothing

- What the page kept with `getWebviewApi().setState` is there for the new page's `getState`. Everything else in the page
  (the DOM, scroll positions, focus, running audio) is gone, so keep drafts and the like with `setState`, and have the
  page announce itself so the extension can send it what it shows
- `webview` and `line` give the current ones, `onMessage` and `allow` apply to each new page, and `onDidDispose` fires
  only when the inset is really gone. Send with `inset.webview.postMessage`, not through a `webview` you kept; a listener
  added with `inset.webview.onDidReceiveMessage` stays on the old page, so use `onMessage`
- When the old inset was above what is on screen, the editor is scrolled so the code stays where it is. VS Code lets an
  extension do this only in the active editor

VS Code makes an inset as wide as the file's longest line and scrolls it sideways with the code. A page that calls
`getWebviewApi` (or `linkToHost`) counters this: its `body` is laid out over the part on screen, short of the minimap.
Size things by percentages of the `body`, not by `vw`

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
import { defineBackground } from "vscode-svelte/entrypoints";

export default defineBackground({
  main({ subscriptions }) {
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

### Files the host reads from the extension's folder

`context.asAbsolutePath("templates/row.html")` and `Uri.joinPath(context.extensionUri, "public", "icon.svg")` read the
installed copy, so `dev` mirrors what you add, change, rename and delete into it: everything in `public/`, `assets/`,
`icons/`, `media/`, `resources/` and `templates/`, and elsewhere what is no code and sits in a folder the installed VSIX
has (`--web` has no VSIX, so only those folders and what the manifest names). Keep those files out of `.vscodeignore`
for the published extension.

After the copy, the entrypoints whose modules name the file, or else its folder, restart; a file nothing names is read as
it is on its next read, and nothing restarts for it. VS Code may keep showing an icon it already loaded from the same
URI: rename the file, or add a query to the URI (`uri.with({ query: "2" })`).

### How each kind maps to VS Code's documentation

| Define function, from `vscode-svelte/entrypoints`                       | VS Code concept                                                | Contribution point                                                                     |
| ----------------------------------------------------------------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `defineBackground({ main, onStop })`                                    | [Extension entry file][anatomy]                                | Any                                                                                    |
| `defineCommand({ command, callback, thisArg })`                         | [`commands.registerCommand`][command]                          | [`commands`][c-commands]                                                               |
| `defineWebviewViewProvider({ viewId, createProvider, options })`        | [`window.registerWebviewViewProvider`][window-api]             | [`views`][c-views]                                                                     |
| `defineCustomEditorProvider({ viewType, createProvider, options })`     | [`window.registerCustomEditorProvider`][editors]               | [`customEditors`][c-editors]                                                           |
| `defineTreeView({ viewId, createProvider, options, onTreeView })`       | [`window.createTreeView`][tree]                                | `views`                                                                                |
| `defineWebviewPanelSerializer({ viewType, createSerializer })`          | [`window.registerWebviewPanelSerializer`][webview]             | `activationEvents`                                                                     |
| `defineUriHandler({ createHandler })`                                   | [`window.registerUriHandler`][window-api]                      | `activationEvents` (`onUri`)                                                           |
| `defineTextDocumentContentProvider({ scheme, createProvider })`         | [`workspace.registerTextDocumentContentProvider`][documents]   | None                                                                                   |
| `defineFileSystemProvider({ scheme, createProvider, options })`         | [`workspace.registerFileSystemProvider`][file-system]          | `activationEvents` (`onFileSystem:<scheme>`)                                           |
| `defineNotebookSerializer({ notebookType, createSerializer, options })` | [`workspace.registerNotebookSerializer`][notebooks]            | `notebooks`, and `onNotebook:<type>` in `activationEvents`                             |
| `defineTaskProvider({ type, createProvider })`                          | [`tasks.registerTaskProvider`][tasks]                          | `taskDefinitions`                                                                      |
| `defineTerminalProfileProvider({ id, createProvider })`                 | [`window.registerTerminalProfileProvider`][window-api]         | `terminal`, and `onTerminalProfile:<id>` in `activationEvents`                         |
| `defineAuthenticationProvider({ id, label, createProvider, options })`  | [`authentication.registerAuthenticationProvider`][auth]        | `authentication`                                                                       |
| `defineLanguageModelTool({ name, createTool })`                         | [`lm.registerTool`][tools]                                     | `languageModelTools`, and `onLanguageModelTool:<name>` in `activationEvents`           |
| `defineChatParticipant({ id, createHandler, onParticipant })`           | [`chat.createChatParticipant`][chat] (the guide is deprecated) | `chatParticipants`, which the contribution points page lists as [`chatAgents`][c-chat] |

`createProvider(context)` is the one addition: it makes the provider on activation, with the
[`ExtensionContext`][context]

Every API not listed here is called inside `defineBackground`s `main`, as documented: [webview panels][webview],
the rest of [language features][language] such as diagnostic collections, and [`window.createOutputChannel`][window-api]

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
[file-system]: https://code.visualstudio.com/api/references/vscode-api#workspace
[c-chat]: https://code.visualstudio.com/api/references/contribution-points#contributes.chatAgents
[auth]: https://code.visualstudio.com/api/references/vscode-api#authentication
[activation]: https://code.visualstudio.com/api/references/activation-events
[extensions-api]: https://code.visualstudio.com/api/references/vscode-api#extensions

### Previews inside the editor

`defineEditorPreviews` draws beside the text it belongs to: an image, a color square or a character, with a hover.
It works in any language. `find` answers what is in a document; drawing, keeping it up to date and disposing it on a
hot swap are done for you

```ts
// entrypoints/color-previews.ts
import { Range } from "vscode";
import { defineEditorPreviews } from "vscode-svelte/entrypoints";

export default defineEditorPreviews({
  selector: ["css", "json"],
  find: document =>
    Array.from(document.getText().matchAll(/#[0-9a-f]{6}/gi), match => ({
      range: new Range(document.positionAt(match.index), document.positionAt(match.index + match[0].length)),
      color: match[0],
      hover: `Color \`${match[0]}\``
    }))
});
```

| Field of a preview | Draws                                                                  |
| ------------------ | ---------------------------------------------------------------------- |
| `image`            | An icon file or a `data:` URI, for example an SVG made on the spot     |
| `color`            | A square of the color                                                  |
| `text`             | Characters, in `fontFamily` if given (a font installed on the machine) |
| `renderOptions`    | Anything else VS Code decorations can do, instead of the three above   |
| `hover`            | Markdown, when the pointer rests on `range`                            |

It reaches as far as VS Code's own decorations: `types` names any number of `DecorationRenderOptions` (gutter
icons, whole-line backgrounds, ruler marks, light and dark variants), a preview picks one with `type` and
`placement: "range"` (or `"after"`), and `renderOptions` takes any per-instance option. `find` is given the editors
showing the document, for their `visibleRanges`. `onPreviews` hands over a controller for commands and settings

```ts
export default defineEditorPreviews({
  selector: "typescript",
  types: { todo: { isWholeLine: true, backgroundColor: "#ffaa0022", overviewRulerColor: "#ffaa00" } },
  find: document => todosOf(document).map(range => ({ range, type: "todo", placement: "range", hover: "To do" })),
  onPreviews: (previews, context) =>
    context.subscriptions.push(commands.registerCommand("todos.toggle", () => (previews.enabled = !previews.enabled)))
});
```

| Controller      | Does                                                                      |
| --------------- | ------------------------------------------------------------------------- |
| `enabled`       | Off clears every editor and stops drawing until it is on again            |
| `refresh(doc?)` | Asks `find` again, for one document or every visible one                  |
| `clear(doc?)`   | Removes the previews until the next refresh                               |
| `previewsOf`    | What `find` answers for a document now                                    |
| `types`         | The decoration types by name, for an `editor.setDecorations` of one's own |

### Custom cursors

`defineCursors` previews the cursors a stylesheet names: `cursor: url(brush.cur) 2 30, pointer` in `.css`, `.scss`,
`.less`, `<style>` and `style=`. The hover shows the real image at its real size, its hotspot marked and the fallback
keyword drawn, and a small copy sits before the value. A table names cursors of your own, so `cursor: grab-brush`
previews too. VS Code already completes the paths in `url()`

```ts
import { defineCursors } from "vscode-svelte/entrypoints";

export default defineCursors({
  cursors: { "grab-brush": { image: "media/brush.cur", hotspot: { x: 2, y: 30 } } }
});
```

### Documentation of symbols

`defineSymbolDocs` documents what an extension adds, in every language of a file: a component tag, its props and their
values, a directive, a CSS property or value, a script member or string. Each symbol is written once, with a `url` to
its reference, and the hover and the documentation of the completion row both read that entry. The rows the Svelte
language server lists are enriched in place, never repeated

```ts
// entrypoints/symbol-docs.ts
import { defineSymbolDocs, SymbolKind } from "vscode-svelte/entrypoints";

export default defineSymbolDocs({
  selector: ["svelte", "css", "typescript"],
  symbols: [{ kind: SymbolKind.MARKUP_TAG, name: "Card", description: "A card.", url: "https://x.dev/card" }]
});
```

[The details](../../API.md#documentation-of-symbols)

### Surround with a component

`defineSurround` adds "Surround with <Component>" to the lightbulb and the Refactor menu for the selection in `.svelte`
files. Name the components valid there; the framework wraps the selection, on its own lines at the same indent when it
spans several

```ts
// entrypoints/surround.ts
import { defineSurround } from "vscode-svelte/entrypoints";

export default defineSurround({
  components: document => ["Card", { name: "Stack", attributes: 'gap="2"', label: "Stack the selection" }]
});
```

## Planned after 0.0.1

- `definePanel`, `defineHover`, `defineDiagnostics` and the other high-level kinds, which take `filePatterns`, `languages` and `run`; the raw `define<Feature>Provider` functions stay as the escape hatch
- `<name>.page/` folders for webview pages, and `.provider.ts` and the other kind suffixes written for every entrypoint by the codemod
