# PADE, host swaps and localization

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
| Custom documents that were edited                     | Kept with their changes and undo history; move to the new code as below             |
| Output channels                                       | Kept, with their logs; `dispose()` on one is ignored                                |
| Webview panels the extension opened                   | Kept with their pages and handed to the new code                                    |
| Tree views                                            | Kept; the new data provider answers; one not contributed yet waits for the manifest |
| Terminals                                             | Kept open; the newest `pty` takes over, and can adopt the old one's process (below) |
| Diagnostic collections                                | Kept with their problems                                                            |
| Status bar and language status items                  | Kept; what changed while running stays unless the new code sets it differently      |
| Test, comment, source control, notebook controllers   | Kept, with test items and runs, threads, commit message and resource groups         |
| Open quick picks and input boxes                      | Stay open; `define*` ones are set up by the new code, others keep their handlers    |
| Pending questions: `show*` picks, inputs, messages    | The command that asked runs again, with the earlier answers (below)                 |
| Test runs in progress                                 | Ended and run again by the new handler of the same profile                          |
| Other registrations: commands, providers              | Disposed and registered again                                                       |
| Event listeners, the context's events included        | Disposed and subscribed again, also on objects without `dispose`, such as messaging |

- A kept terminal's old `pty` is closed and the new one opened, which ends what the old one ran. To keep it running,
  make both a `HandoffPseudoterminal` from `vscode-svelte/entrypoints` with the same `handoffVersion`: the old one's
  `handoff()` detaches its listeners and returns its state, such as the child process, and the new one's
  `adopt(state, dimensions)` takes it. Either happens when the new code creates the terminal again
- An edited custom document moves to the new code by handoff when both providers are a `HandoffCustomEditorProvider`
  with the same `handoffVersion` and every edit it fires has an `edit` (a `HandoffEditEvent`): `handoff(document)` returns
  the unsaved state as data, `adopt(uri, state)` makes the new document from it, and `undoEdit` and `redoEdit` apply the
  history made before the swap. Without that, the new provider opens the backup `backupCustomDocument` writes, and the
  old document stays behind it for its undo history. With neither, or with differing versions, the document keeps the
  code that opened it until you close it, and `dev` says so
- A live instance of a module's top-level class moves to the class's new version, and gets the public fields it lacks,
  once the old code has stopped, what it registered is disposed and the new `activate` has run; the initializer of
  such a field runs when it is first read. The instance keeps the version that made it when it is frozen, when either
  version of the class has `#private` members, or when the class had more than 10,000 instances at once or made so many in one go, which the
  extension host's log says at the first edit
- What the new code does not create again in `activate` is disposed, except terminals. Your own `dispose()` on a kept
  resource applies a moment later
- A box opened without `define*` finishes with the old code. A command waiting on `showQuickPick` or `showInputBox` is
  asked again right after the swap, with what was typed in an input box; one waiting on a message or dialog runs again once
  you answer it. Earlier answers of that run are given again. A question asked outside a command finishes with the old code
- A test run in progress is ended and its request goes to the new handler of the profile with the same label and kind
- An open `define*` box stays: the new command sets that same box up, so a multi-step flow restarts. What you
  typed and the rows you were on stay, and `onDidChangeValue` does not fire for them. If the new command makes the other
  kind of box, a new one opens with what you typed
- A webview panel handed to a serializer gets the state its page saved with `setState`, if the page got its API from
  `vscode-svelte/page` and is alive (shown, or `retainContextWhenHidden`); otherwise `undefined`. One with neither a command nor a serializer stays unanswered
  until code creates that view type
- `retainContextWhenHidden` of a webview view or custom editor applies at once: `dev` registers every one retained, and
  gives a page you do not retain a new document when it is hidden
- So do `enableFindWidget` and `supportsMultipleEditorsPerDocument`, with editors open: `dev` registers both on, keeps
  Ctrl+F from VS Code where the code has no find widget, and shows the editor already open in place of a second one
  where it allows one of each document
- A dependency in `node_modules` that calls `require("vscode")` or, as an ES module, imports `vscode` gets the same
  live API
- A page calls `onHostSwap` from `vscode-svelte/page` to send its "ready" or state request again to the new host
- The theme stays live: VS Code pushes its theme variables into the page
- `install --extensions-dir <folder>` targets another set of installed extensions; the default is
  `~/.vscode/extensions`
- The installed extension's `main` names a `.cjs` file, which the loader replaces; for an `.mjs` `main`, the file of
  the same name with `.cjs`
- To go back, install the packaged `.vsix` again

`vscode-svelte.config.ts` in the extension folder is optional. Its default export is the config (see `src/shared/config.ts`), every
key optional: `vite.host`, a Vite config of the host modules (`dev` takes its `resolve.alias` and `define`, and refuses plugins; an edit applies without a window reload); `vite.pages`, the webviews' Vite config
(`vite.config.ts` when there is one); `rootAlias` (`true`); `cssKeywords` and `htmlAttributes` (`true`: a built extension documents CSS keywords and HTML attributes by itself, not yet under `dev`); `lazyActivation` (`false`, see [Manifest](./manifest.md#manifest)); and `port` (5173), which each extension developed at the same time needs its own.
vscode-svelte sets the pages' Vite `root` to `entrypoints`

| From `vscode-svelte/webview`                                      | What it gives                                                                     |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `showPage({ webview, extensionUri, page, isMessage, onMessage })` | Shows a page in a webview and passes on the messages that `isMessage` accepts     |
| `pageHtml({ webview, extensionUri, page })`                       | The page's HTML: the development shell under the loader, the built page otherwise |
| `pageOptions(extensionUri)`                                       | The webview options: scripts on, the built pages as the only local resources      |
| `devPageHtml`, `devPagesOrigin()`                                 | The development shell alone, and the server it loads from                         |

| `build` writes        | From                                   | As                                                                               |
| --------------------- | -------------------------------------- | -------------------------------------------------------------------------------- |
| The manifest's `main` | The host entrypoints, with `vite.host` | One minified file, CommonJS or an ES module; dependencies bundled, `vscode` kept |
| `out/pages`           | Each `entrypoints/<page>/main.ts`      | `<page>.js` and, when it has styles, `<page>.css`; emptied first                 |

- `<page>.css` gathers the page's styles with those of the modules it shares with other pages, in the order the page
  imports them. What Vite put into one file, the sheets that the same pages use, stays together
- The built page runs under a strict policy: its script by a fresh nonce, images, fonts, media and `fetch` only from the extension,
  and styles from the extension or inline, which Svelte's `style:` directives and transitions write
- A dependency that needs its own files (a native addon, `.wasm`, prebuilt binaries, or one named in
  `shippedDependencies`) is copied with its dependencies into `out/node_modules` instead. Native files make the VSIX
  platform specific: `vsce package --target <platform>`. [Details and limits](../../API.md#dependencies-that-need-their-own-files)
- `vsce package --no-dependencies` then packages it; keep `out/` out of `.vscodeignore`

An extension without webviews has no `main.ts` page and needs no configuration

The host modules build on vscode-svelte's own Vite, whatever Vite the extension pins, with the `paths` of
the extension's `tsconfig.json` resolved too, and an extension without webviews needs no Vite; the pages build on the extension's own `vite`

`bun run check`, `bun run test` and `bun run lint` verify this framework

### Completions, hovers and docs, live

- A language feature provider (`registerCompletionItemProvider`, `registerHoverProvider`, and the rest) is disposed and
  registered again on each swap, so the next request reaches the new code, and one provider stays registered, not the
  old one beside the new. VS Code asks a provider again on the next trigger: a completion or hover widget that is
  already open shows the new answer when it is triggered again
- Data a provider uses, such as a generated JSON file of its docs, reaches the new code when the host module
  imports it (`import docs from "./docs.json"`): an edit of the file swaps the module like an edit of its code. A
  file a host module reads with `fs` (`readFileSync`, `readFile`, `promises.readFile`), when it activates or in a
  request, is watched from then on: an edit of its text runs that module again, without an edit of any code, and a
  write of the same text does nothing. `dev` does this only; a built extension reads its files as written
- Files VS Code's own HTML and CSS servers read (`html.customData`, `css.customData`) are VS Code's to re-read

### What a dev session costs

- One `vscode-dev` per session: when an edit of vscode-svelte's own Rust rebuilds it, the first
  `vscode-dev` starts the new one and the old one ends, so rebuilding never leaves a chain of idle
  processes behind
- Idle means no CPU: files are watched by events (one recursive watcher on the extension, which skips
  `node_modules` and `.git`); the only timer is a half-second look at the host's swap report, which
  reads one file
- Everything it starts runs below normal priority, so the editor keeps the processor
- Edited host modules run as functions, not as native ES modules: Node never unloads an ES module, so each edit
  would stay in the extension host until the window closes, while 200 edits of a module now keep at most 2 versions.
  The shipped extension is a bundle and runs the same code either way. `VSCODE_SVELTE_MODULE_FORMAT=native` goes
  back to native modules, with a log line past 500 versions or 50 MB suggesting a reload

## Localization

`vscode-svelte/i18n` is chrome.i18n for extensions: `_locales/<locale>/messages.json` catalogs, `getMessage`, `__MSG_key__` in `package.json` turned into `package.nls*.json` at build, missing and unused keys failing the build. See `API.md`.
