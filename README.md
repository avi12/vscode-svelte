# vscode-svelte

<img src="assets/logo.svg" alt="" width="96">

Live development for a VS Code extension with Svelte webviews, the counterpart of `intellij-svelte dev`: edits swap
in only what changed, never a window reload

[Start developing](#start-developing) · [Your own extension](#your-own-extension) · [Commands](#commands) · [Entrypoints](#entrypoints) ·
[Components](#components) · [Native UI from a page](#native-ui-from-a-page) · [Host swaps](#host-swaps) ·
[Examples](examples/README.md) · [API](API.md) · [Contributing](CONTRIBUTING.md)

## Start developing

Needs [Bun](https://bun.sh), Node 24 and VS Code's `code` command

```sh
bun run dev counter-view          # an example, by its folder name
bun run dev ../my-extension       # any extension folder
```

It installs the dependencies, installs the extension once if VS Code does not have it, points the installed copy at
the sources and serves until stopped. Reload the window once, after the first run

`dev` serves the host modules with a Rust server, built with Cargo when missing (needs [Rust](https://rustup.rs) and
`intellij-svelte` checked out beside this repository), and webview pages with a second one that never reloads them;
see [`API.md`](API.md#the-dev-server). `build` bundles with Vite, and checks the manifest and the catalogs with
`vscode-dev`, so it needs Rust too

The dev loop is Rust too (`vscode-dev`): it watches, compares contents and keeps the servers running, and starts Node
only for what needs JavaScript (reading `vscode-svelte.config.ts`), in a process that ends
with its answer. Child processes run at below normal priority. A package script that builds and runs `vscode-dev`
directly, as the examples' `dev` does, keeps no Node process alive; `vscode-svelte dev` starts the same binary and
waits for it

## Your own extension

Create one beside this repository, and link it to this checkout (vscode-svelte is not on npm yet)

```sh
bun install && bun link                    # in vscode-svelte, once
cd .. && node vscode-svelte/src/cli.ts create my-extension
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
import { defineExtension } from "vscode-svelte/entrypoint";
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

export default defineExtension({ activate });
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

More in [`examples/`](examples/README.md): `surround-kit`, `quick-docs`, `css-lab` and `link-resolver` are one small extension each for `defineSurround`, `defineSymbolDocs`, `defineCursors` with the CSS value pictures, and the link resolver

## Commands

| Command                 | What it does                                                                             |
| ----------------------- | ---------------------------------------------------------------------------------------- |
| `vscode-svelte install` | Points your installed copy of the extension at its sources; reload the window once       |
| `vscode-svelte dev`     | Serves the webviews, and applies every other change to the installed copy while you edit |
| `vscode-svelte build`   | Builds the extension for packaging, so it needs no build script of its own               |

Coding agents: read [`API.md`](API.md)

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
| The manifest's other keys (`displayName`, `icon`, …)             | Applied live where VS Code allows (see [Manifest](#manifest))               |

A loader module that changes is swapped in place. What it keeps (the views, panels, terminals and registrations on
screen, and the counters and scopes behind them) lives in a store, and every function VS Code or your entrypoints hold
is a stand-in that looks up the newest code by name, so the next call, from an open view or a registered command
included, runs the edited module. The loader's kernel, which makes the stand-ins, and its web relay are the parts that
cannot be swapped under what holds them. A loader that starts anew instead ends what it registered and registers it
again: open panels, views, terminals and output channels of your extension start afresh. The same happens when a change
to what the store holds raises its version (`CORE_VERSION`). A change that does not load leaves what runs as it is

All of these need `vscode-svelte dev`, which an extension without webviews runs too, and an extension without code,
such as a theme: its installed copy gets the loader as its `main`. Reload the window once after the first run

### Contributions

VS Code reads an extension's manifest again only when a window loads, and cannot remove an extension that has activated.
It does add and remove, while it runs, an extension without code. So the installed copy of your extension holds no
`contributes`, and each part of it is a small companion extension in `vscode-svelte-hot/` of the installed folder, which
the loader adds to and removes from the profile's `extensions.json`. Only the parts that changed are swapped: each view
container (alone, without its views), each view, theme, custom editor and notebook on its own, every other kind as a whole.
A new companion is added before the old one goes where VS Code allows it (a theme, a view with a new id), so your chosen
theme stays chosen and an open container stays open; a view whose id stays is removed and added in turn, with a stand-in view
holding the container open if it was the last. Only a change of the container's own id, title or icon recreates it, which
VS Code cannot do in place. The Extensions view lists the companions

In the extension host, your extension's `packageJSON` holds the source manifest's contributions and other keys, which
VS Code reads where you register, such as `createRendererMessaging`, with `%key%` texts in the window's language

The documented ids work, also in `command:` links of the manifest's texts, walkthrough pages, `MarkdownString`s and
webviews: `workbench.action.openWalkthrough` with `publisher.name#id`, and `workbench.action.openSettings`
with `@ext:publisher.name` reach the companion that holds the walkthrough or the settings. A webview rendering such a
link needs `enableCommandUris` and `vscode-svelte/page`

A companion keeps the id it was first installed under (`publisher.name-hot-...`, kept in `pinned.json` beside the
companions), so renaming the extension swaps none of them and what they hold open stays open. The docs links still name
the extension's current id. The webview views the old loader left open are bound to the new loader's providers

If the extension declares `enabledApiProposals`, the contributions VS Code gates on them (`chatSessions`,
`languageModelChatProviders`) live in two places, and a window uses exactly one. The cold-start rule:

- A window started with the extension's id in `argv.json` (`enable-proposed-api`) loads them from the installed
  manifest, as it loads the extension, so chat is there from the first moment. The loader sees that they survived and
  lists no carrier: it takes the carrier off the list, and nothing registers a type twice
- A window started without the id gets them from one carrier companion, written as a built-in extension, which VS Code
  keeps the proposals of while the window runs. VS Code drops a built-in extension that no system extension matches each
  time a window loads, so after a reload the carrier is gone for the first second or two; the loader takes it off the
  list and puts it back as soon as it runs, with no reload, and the types register again. Until then, and for a type
  added since the window loaded, a status bar item opens a session. The cost: `--disable-extensions` does not disable
  the carrier

`vscode-svelte dev --enable-proposed-api` (or `install`) is your consent to list the extension in VS Code's `argv.json`;
nothing writes the file without it, and VS Code reads it once at startup, so `dev` tells you to restart

### Manifest

`package.json` can change while the extension runs. Nothing reloads the window

| Key                                                | Under `dev`                                                                                                                                                                             |
| -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`, `engines`, `%key%` texts                | The running extension takes them; an `engines.vscode` newer than your VS Code is said                                                                                                   |
| `displayName`, `description`, `icon`, `categories` | The Extensions view reads them again: the loader sets the extension's listed version aside for a moment                                                                                 |
| `README.md`, `CHANGELOG.md`, `LICENSE`             | Copied; the detail page shows them when opened                                                                                                                                          |
| `extensionDependencies`, `extensionPack`           | New ones are installed by VS Code's own command; none is ever uninstalled                                                                                                               |
| `capabilities`                                     | The entrypoints stop in an untrusted or virtual workspace you refuse; restricted settings stay restricted                                                                               |
| `type`, `imports`, `exports`                       | The host modules restart on a new module runner                                                                                                                                         |
| `main`                                             | Nothing to apply: the running loader stays where it is                                                                                                                                  |
| `name`, `publisher`                                | A new extension takes over at once, with its state and storage folders; secrets do not follow. The companions keep their ids and open views move to the new loader                      |
| `contributes.typescriptServerPlugins`              | Added and removed behind one proxy plugin, without restarting tsserver                                                                                                                  |
| `browser`                                          | Nothing to apply: a desktop window runs `main`                                                                                                                                          |
| `extensionKind`                                    | Nothing to apply in a local window; a remote one keeps the host it picked, and `dev` says so                                                                                            |
| `contributes.chatSessions` (proposed)              | Carried by a built-in companion, so a new type registers live; if VS Code drops its proposals, a status bar item opens a session of it                                                  |
| A proposed API in `enabledApiProposals`            | Your code can call it after one restart that lists the extension (`dev --enable-proposed-api` writes `argv.json`); the contributions gated on it come back by themselves after a reload |

The window's own copy of the manifest, which Running Extensions and the trust banner show, stays until you reload it.
The first TypeScript plugin restarts tsserver once. Behind the proxy a plugin has another name to tsserver, so
`configurePlugin` calls by its name do not reach it; a plugin with a `configNamespace` stays under its own name, and
adding or removing one restarts tsserver

`dev` activates your extension in every window. With `lazyActivation: true` in `vscode-svelte.config.ts` it activates by
its events, as the published one does, from the second window after installing (the first lists the companions). VS Code
reads the events as it adds the extension, so while no window has activated it, a change takes it off the list of
installed extensions for two seconds and adds it again, with the new ones

In a display language other than English, `vscode.l10n` answers from your source bundle,
`<l10n>/bundle.l10n.<env.language>.json`, as VS Code does (no parent locale). An edit of it starts the entrypoints anew

The swap relies on how VS Code behaves. When it stops behaving so, the loader says once, in a warning and its output
channel, what was not applied, to reload the window yourself, and that vscode-svelte's dev server needs an update for
your VS Code version. Errors of your own code keep their own messages

`bun run matrix` (Windows, with `ext-dev-server` checked out beside this repository) makes one change of each kind in a
real VS Code on a private desktop, so no window shows or takes the focus, and checks what swapped and what survived;
`--only <pattern>` and `--out <file>` narrow and record it

A page never reloads itself. Only a page that never started, which shows nothing, is loaded again through the host: a
page shown by `showPage`, or with a `createWindowBridge` that receives its messages, gets this

## Integration tests, publishing and stack traces

`vscode-svelte test [--tests <file>] [--vscode-version <version>] [--workspace <folder>] [--web] [-- <arguments>]`
builds the extension and runs your tests:

- By default in a downloaded VS Code with temporary user data and extensions folders, so your own VS Code is never
  touched. The tests file (`test/index.cjs`, else `test/index.ts`) exports `run()`, which throws when a test fails; a
  TypeScript one is compiled with the host modules' aliases. `--workspace` opens a folder or `.code-workspace` file, the
  extensions in `extensionDependencies` are installed first, and what follows `--` goes to VS Code
- With a `.vscode-test.*` file and no `--tests`, in [`@vscode/test-cli`](https://github.com/microsoft/vscode-test-cli)
  (install it), which runs each of its configurations; what follows `--` goes to it, such as `--label unit`
- With `--web`, in a headless browser with [`@vscode/test-web`](https://github.com/microsoft/vscode-test-web) (install
  it); the manifest needs `browser`, the tests are bundled for a web worker, `--vscode-version` is `stable` or
  `insiders`, `--workspace` is a folder, and what follows `--` goes to `vscode-test-web`

Keep `test/` out of the package with `.vscodeignore`

`vscode-svelte publish [-- <vsce arguments>]` builds, then runs `vsce publish --no-dependencies`; authentication is
`vsce`'s own (`vsce login` or `VSCE_PAT`)

In development, errors from host modules name the source file, line and column. For the built extension, and for
`vscode:uninstall` scripts and minifying, see [`API.md`](API.md#what-build-leaves-to-hostconfigfile)

### Public API

When one entrypoint's `activate` returns a value, that very value is the extension's [`exports`][extensions-api]: a
class instance with its methods, a function or a primitive. When several do, each must return a plain object, and their
properties are merged; a key two of them export is an error.

Under `dev`, other extensions get a stand-in that forwards to what the newest version returned. A method they stored in
a variable keeps running the old code, and the stand-in cannot be cloned or sent as it is. A change to a primitive, or
between a function and an object, reaches them on their next read of `exports`, with no reload. A stand-in they stored
before the change keeps the kind it had: an object silently loses its methods, and calling a function that is now
something else throws. Where `dev` cannot redirect VS Code's `exports`, the output channel says a window reload is
needed.

### Markdown preview plugins

Contribute `"markdown.markdownItPlugins": true` in `package.json` and return the plugin:

```ts
export default defineExtension({
  activate: () => ({ extendMarkdownIt: md => md.use(plugin) })
});
```

`dev` swaps an edited plugin and refreshes the open previews, as it does when you add or remove the contribution: the
installed copy always holds it, and keeps the preview's parser as it is while your manifest does not.

## Renderers, previews, servers and workers

| File in `entrypoints/` | Bundle                    | Wire it up                                                                 |
| ---------------------- | ------------------------- | -------------------------------------------------------------------------- |
| `<name>.renderer.ts`   | `out/renderers/<name>.js` | `contributes.notebookRenderer[].entrypoint`                                |
| `<name>.preview.ts`    | `out/preview/<name>.js`   | `contributes["markdown.previewScripts"]` and `["markdown.previewStyles"]`  |
| `<name>.server.ts`     | `out/servers/<name>.cjs`  | `context.asAbsolutePath("out/servers/<name>.cjs")` in your language client |
| `<name>.worker.ts`     | `out/workers/<name>.cjs`  | `new Worker(context.asAbsolutePath("out/workers/<name>.cjs"))`             |

None of them can import `vscode`. A renderer imports CSS with `?inline`. Server and worker bundles are for the Node
extension host only. While `dev` runs:

- Renderers and preview scripts swap into open notebooks and previews; reopen any that were open before `dev` started
- A preview script should `export function dispose()` that undoes what it added
- A server or worker edit restarts the entrypoints whose modules name its file (all of them when none does), so stop
  your client or worker when disposed
- A renderer that extends another swaps inside its parent: what it registered is replaced, a `markdown-it` it extended
  is put back first, and the parent's outputs are rendered again. A script that adds to the page itself should
  `export function dispose()`
- `vscode-svelte install` puts what swaps these bundles in place before the window loads them
- A changed TypeScript plugin shell restarts the TypeScript server by itself, and nothing else
- `dev` writes unminified bundles to `out/`; run `build` before packaging

## Previews

A webview is blank until its page's script has run. `showPage` and `showPageInset` take `preview`, HTML shown from the
first paint; the page removes it with `removePreview` of `vscode-svelte/page` once it shows the real thing

## What a page may load

`showPage` and `showPageInset` give a page a strict Content Security Policy, and the built pages as its only local
files. `csp` adds sources to the policy, in `dev` and in the build alike (`pageHtml` takes it too), and `options` adds
[webview options](https://code.visualstudio.com/api/references/vscode-api#WebviewOptions):

```ts
showPage({
  webview,
  extensionUri,
  page: "counter",
  csp: { connect: ["https://api.example.com", "wss://api.example.com"], frame: ["https://example.com"] },
  options: { localResourceRoots: [context.globalStorageUri], enableCommandUris: true }
});
```

- `csp` takes `connect`, `img`, `font`, `media` and `frame`, one source in each entry
- Options already set on the webview stay, and the built pages stay a local root. A file outside the local roots does
  not load, so name its folder to show it through `webview.asWebviewUri` or to `fetch` it
- Under `dev` an edited `csp` applies to the open page at once: the page there allows any network source, and warns in
  its console of one `csp` does not declare, which the build blocks
- So do the other options: VS Code loads a new document for them, so the open page is served what its own lacks by the
  extension host (see [State across hot swaps](#state-across-hot-swaps))

## Page imports and Vite plugins in `dev`

The pages' dev server runs without Vite, and hands your Vite config's plugins and PostCSS config what it does not
compile itself (Tailwind, UnoCSS, Less, `?worker` and the like), which hot swaps too. Component `<style>` blocks go
through `preprocess` in `svelte.config.js` alone. See [the dev server](API.md#the-dev-server).

## State across hot swaps

A swap never loads a new document into a view, editor, panel or inset you see. A small script `dev` puts ahead of each
page takes the open document to a new version's HTML and webview options, and VS Code is given them once the page is
hidden and not retained. A remounted page gets back what was typed in it.

- Changed texts and attributes are patched in place, and the page's listeners stay
- New elements or scripts replace the body and run the scripts again, after ending their listeners and timers.
  Typed values and the scroll position stay, and `getState` returns what the page last saved
- `enableScripts` and `enableForms` switch in place: `dev` gives every webview both, and what the code leaves off the
  page's policy and the script hold back
- A file in a newly added `localResourceRoots` folder, a newly mapped port and a source a new policy names are read by
  the extension host for `fetch`, images, media and stylesheets; `XMLHttpRequest` and `WebSocket` do not go that way

An edited rune module (`*.svelte.ts` or `*.svelte.js`) keeps its `$state`: each value goes on in the new code, unless you
edited its initial value, which then applies. State made after the module was evaluated is not carried.

A swapped host module starts over. `swapMemory(name)` of `vscode-svelte/entrypoint` keeps plain data for the next
version: `keep` it in a disposable or `deactivate`, `take` it in `activate`, and check what comes back

## Graphics across hot swaps

A page draws with whatever the webview offers, and VS Code's webviews offer it all: Canvas 2D, an `OffscreenCanvas`
drawn from a worker, WebGL, WebGL 2 and WebGPU (`navigator.gpu` gives a hardware adapter and device, with no flag and
no setting). A swap evaluates the edited module and its importers anew, so what a scene must keep goes through
`vscode-svelte/page`:

- `keepCanvas(key)` and `placeCanvas(canvas)` (`{@attach placeCanvas(canvas)}`): one canvas, and so one context,
  however often the component that shows it remounts
- `keep({ key, create, deps?, dispose? })`: a context, GPU device, buffer, texture, worker or scene state, made once;
  a change of `deps` (a shader's `?raw` text) disposes it and makes it anew
- `renderLoop({ key, frame })`: one loop per key; a swap hands it the new `frame`, so it never draws twice
- `startWorker(url)`: a module worker from `new URL("./x.worker.js", import.meta.url)`, which a webview cannot start
  from another origin directly

Shaders come in with `?raw`, textures and models with `?url`, and WebAssembly compiles under the page's policy.
`examples/graphics` spins a WebGL cube and draws a chart that both keep running while you edit them.

## Web requests across hot swaps

In `dev`, the bare `fetch` of a host module goes through `vscode-relay`, a Rust process the loader starts with the
first request and keeps while it lives. A hot swap neither cancels nor resends a request in flight:

- When the next version of the same entrypoint asks for the same thing while the request is in flight, or before its
  response was consumed, it gets that response. Within one version every request is sent, and a consumed response is
  gone: nothing is cached
- A request the swapped-out version aborts while or after it is torn down goes on, for the next version to take
- A [`defineRequest`](API.md#web-requests) entrypoint gets its responses without anything asking again
- The same thing means: entrypoint, method, URL, headers and body. Left out are `Date` and trace headers; of an AWS
  Signature V4 or OAuth 1 signature everything that changes per signing; and other signature, nonce and timestamp
  headers and query parameters only when `Authorization`, a cookie, an AWS, Google or OAuth user identity, or
  `identity.principal` still tells users apart. An API key does not, as one may serve every user. A new bearer token is
  another request. `init.identity` overrides this: `key` for what is asked, `principal` for who asks

`build` keeps Node's `fetch`. Limits of `dev`:

- Only the bare name `fetch` in host modules: not `globalThis.fetch`, `node:http`, or code in `node_modules`. A module
  that declares its own `fetch` keeps that one
- Node's own `fetch` sends, with nothing held: a stream or `Request` body, a request body over 8 MiB, `redirect` other
  than `follow`, `dispatcher`, `integrity`, and URLs that are not `http` or `https`
- A response over 8 MiB, or past 64 MiB held altogether, streams through to its latest reader and is held for no one
- A response nothing claims is dropped after 2 minutes; a request nothing reads is cancelled after 10
- The relay decides the way out as VS Code does for the built extension, reading the `http` settings at every request:
  `http.proxy`, `http.noProxy`, `http.proxyAuthorization` and `http.proxySupport`, then `HTTP_PROXY`, `HTTPS_PROXY` and
  `NO_PROXY`, then the system's proxy; loopback addresses go direct. It trusts the operating system's certificates and
  `NODE_EXTRA_CA_CERTS`. Neither it nor the built extension's `fetch` keeps cookies
- With `http.fetchAdditionalSupport` or `http.systemCertificates` off, or `http.electronFetch` on, the extension host's
  own `fetch` sends and nothing is held: turning the first off is how to leave the relay out
- It runs no proxy auto-configuration (PAC) script and no Kerberos or NTLM proxy sign-in, which VS Code does; behind
  such a proxy set `http.fetchAdditionalSupport` as your built extension needs, or name the proxy in `http.proxy`
- It listens on no port, writes no request or response to a log or disk, and ends with the extension host

## Timers and processes across hot swaps

A built extension loses its timers when it restarts. In `dev` a swapped-out entrypoint loses them too, even those no
`context.subscriptions` holds:

- `setTimeout`, `setInterval` and `setImmediate` by their bare names, those of `node:timers` and `node:timers/promises`.
  A wait of `timers/promises` then neither resolves nor rejects, and what the old code starts afterwards ends at once
- Context keys it set with `setContext` and the next version did not set again are reset
- A timer a module starts while it is first evaluated lasts until an edit of that module, since an unchanged module is
  not evaluated again. A lazily started one in an unchanged module ends with the generation that started it, so keep
  what must last in `activate`
- What a custom document's code starts (in `openCustomDocument`, `adopt`, its edits' `undo` and `redo`, and save,
  revert and backup) lasts as long as the document, also when an edited one keeps the old code
- What a pseudoterminal's methods start stays with its terminal, which is open across swaps: its `close` ends it

Child processes keep running across a swap, since one may be handed to the new code, for example with `swapMemory`. End
the ones that must not outlive their entrypoint through `context.subscriptions`.

Not tracked, so dispose of these through `context.subscriptions`: `globalThis.setTimeout` and the like, anything started
by code in `node_modules` or through `require`, sockets, servers and ports, file watchers of `node:fs`, worker threads,
`process.on` listeners, `AbortSignal.timeout`, and in a web worker anything but timers and
context keys. `build` changes none of this code.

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

| Define function, from `vscode-svelte/entrypoint`                          | VS Code concept                                                | Contribution point                                                                     |
| ------------------------------------------------------------------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| `defineExtension({ activate, deactivate })`                               | [Extension entry file][anatomy]                                | Any                                                                                    |
| `defineCommand({ command, callback, thisArg })`                           | [`commands.registerCommand`][command]                          | [`commands`][c-commands]                                                               |
| `defineWebviewViewProvider({ viewId, createProvider, options })`          | [`window.registerWebviewViewProvider`][window-api]             | [`views`][c-views]                                                                     |
| `defineCustomEditorProvider({ viewType, createProvider, options })`       | [`window.registerCustomEditorProvider`][editors]               | [`customEditors`][c-editors]                                                           |
| `defineTreeDataProvider({ viewId, createProvider, options, onTreeView })` | [`window.createTreeView`][tree]                                | `views`                                                                                |
| `defineWebviewPanelSerializer({ viewType, createSerializer })`            | [`window.registerWebviewPanelSerializer`][webview]             | `activationEvents`                                                                     |
| `defineUriHandler({ createHandler })`                                     | [`window.registerUriHandler`][window-api]                      | `activationEvents` (`onUri`)                                                           |
| `defineTextDocumentContentProvider({ scheme, createProvider })`           | [`workspace.registerTextDocumentContentProvider`][documents]   | None                                                                                   |
| `defineFileSystemProvider({ scheme, createProvider, options })`           | [`workspace.registerFileSystemProvider`][file-system]          | `activationEvents` (`onFileSystem:<scheme>`)                                           |
| `defineNotebookSerializer({ notebookType, createSerializer, options })`   | [`workspace.registerNotebookSerializer`][notebooks]            | `notebooks`, and `onNotebook:<type>` in `activationEvents`                             |
| `defineTaskProvider({ type, createProvider })`                            | [`tasks.registerTaskProvider`][tasks]                          | `taskDefinitions`                                                                      |
| `defineTerminalProfileProvider({ id, createProvider })`                   | [`window.registerTerminalProfileProvider`][window-api]         | `terminal`, and `onTerminalProfile:<id>` in `activationEvents`                         |
| `defineAuthenticationProvider({ id, label, createProvider, options })`    | [`authentication.registerAuthenticationProvider`][auth]        | `authentication`                                                                       |
| `defineLanguageModelTool({ name, createTool })`                           | [`lm.registerTool`][tools]                                     | `languageModelTools`, and `onLanguageModelTool:<name>` in `activationEvents`           |
| `defineChatParticipant({ id, createHandler, onParticipant })`             | [`chat.createChatParticipant`][chat] (the guide is deprecated) | `chatParticipants`, which the contribution points page lists as [`chatAgents`][c-chat] |

`createProvider(context)` is the one addition: it makes the provider on activation, with the
[`ExtensionContext`][context]

Every API not listed here is called inside `defineExtension`'s `activate`, as documented: [webview panels][webview],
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
import { defineEditorPreviews } from "vscode-svelte/entrypoint";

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
import { defineCursors } from "vscode-svelte/entrypoint";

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
import { defineSymbolDocs, SymbolKind } from "vscode-svelte/entrypoint";

export default defineSymbolDocs({
  selector: ["svelte", "css", "typescript"],
  symbols: [{ kind: SymbolKind.MARKUP_TAG, name: "Card", description: "A card.", url: "https://x.dev/card" }]
});
```

[The details](API.md#documentation-of-symbols)

### Surround with a component

`defineSurround` adds "Surround with <Component>" to the lightbulb and the Refactor menu for the selection in `.svelte`
files. Name the components valid there; the framework wraps the selection, on its own lines at the same indent when it
spans several

```ts
// entrypoints/surround.ts
import { defineSurround } from "vscode-svelte/entrypoint";

export default defineSurround({
  components: document => ["Card", { name: "Stack", attributes: 'gap="2"', label: "Stack the selection" }]
});
```

### More kinds: language features and platform surfaces

Each is the VS Code function it is named after; what it makes is disposed with its context, so under `dev` a swap
disposes it and registers it anew. Nothing here needs a window reload

| Define function                                                                                | VS Code function                                                                 | Contribution point or activation event                               |
| ---------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| `define<Feature>Provider({ selector, createProvider, extra })`, thirty-one of them (see below) | [`languages.register<Feature>Provider`][language]                                | `onLanguage:<id>` (generated for a contributed language)             |
| `defineWorkspaceSymbolProvider({ createProvider })`                                            | `languages.registerWorkspaceSymbolProvider`                                      | None                                                                 |
| `defineTerminalLinkProvider({ createProvider })`                                               | [`window.registerTerminalLinkProvider`][window-api]                              | None                                                                 |
| `defineFileDecorationProvider({ createProvider })`                                             | [`window.registerFileDecorationProvider`][window-api]                            | None                                                                 |
| `defineDecorationType({ options, onDecorationType })`                                          | [`window.createTextEditorDecorationType`][window-api]                            | None                                                                 |
| `defineEditorPreviews({ selector, find, onDidChange })` ([below](#previews-inside-the-editor)) | A decoration type and a hover provider                                           | `onLanguage:<id>`                                                    |
| `defineCursors({ cursors })` ([below](#custom-cursors))                                        | A hover provider and a decoration type                                           | `onLanguage:<id>`                                                    |
| `defineSymbolDocs({ selector, symbols, resolvers })` ([below](#documentation-of-symbols))      | A hover provider, and the Svelte server's completion rows enriched               | `onLanguage:<id>`                                                    |
| `defineStatusBarItem({ id, name, alignment, priority, text, tooltip, command, onItem })`       | [`window.createStatusBarItem`][window-api]                                       | None                                                                 |
| `defineTestController({ id, label, onController })`                                            | [`tests.createTestController`][testing]                                          | None                                                                 |
| `defineSourceControl({ id, label, rootUri, onSourceControl })`                                 | [`scm.createSourceControl`][scm]                                                 | None                                                                 |
| `defineCommentController({ id, label, onController })`                                         | [`comments.createCommentController`][comments]                                   | `menus` for its comment actions                                      |
| `defineNotebookController({ id, notebookType, label, handler, onController })`                 | [`notebooks.createNotebookController`][notebooks]                                | `notebooks`                                                          |
| `defineNotebookCellStatusBarItemProvider({ notebookType, createProvider })`                    | `notebooks.registerNotebookCellStatusBarItemProvider`                            | `notebooks`                                                          |
| `defineDebugAdapterDescriptorFactory({ debugType, createFactory })`                            | [`debug.registerDebugAdapterDescriptorFactory`][debug]                           | `debuggers` and `onDebug…` events                                    |
| `defineDebugConfigurationProvider({ debugType, createProvider, triggerKind })`                 | `debug.registerDebugConfigurationProvider`                                       | `debuggers`, `onDebugInitialConfigurations`, `onDebugResolve:<type>` |
| `defineDebugAdapterTrackerFactory({ debugType, createFactory })`                               | `debug.registerDebugAdapterTrackerFactory`                                       | `onDebugAdapterProtocolTracker:<type>`                               |
| `defineLanguageClient({ createClient })`                                                       | [`LanguageClient.start` and `stop`][lsp] of `vscode-languageclient`              | `onLanguage:<id>`                                                    |
| `defineMcpServerDefinitionProvider({ id, createProvider })`                                    | `lm.registerMcpServerDefinitionProvider`                                         | `mcpServerDefinitionProviders`                                       |
| `defineLanguageModelChatProvider({ vendor, createProvider })`                                  | `lm.registerLanguageModelChatProvider`                                           | `languageModelChatProviders`                                         |
| `defineCustomTextEditorProvider`, `defineCustomReadonlyEditorProvider`                         | [`window.registerCustomEditorProvider`][editors] for each of the three providers | `customEditors`                                                      |

The language features are `CompletionItem`, `InlineCompletionItem`, `CodeActions`, `CodeLens`, `Definition`,
`Declaration`, `Implementation`, `TypeDefinition`, `Reference`, `Hover`, `EvaluatableExpression`, `InlineValues`,
`DocumentHighlight`, `DocumentSymbol`, `Rename`, `DocumentSemanticTokens`, `DocumentRangeSemanticTokens`,
`DocumentFormattingEdit`, `DocumentRangeFormattingEdit`, `OnTypeFormattingEdit`, `SignatureHelp`, `DocumentLink`,
`Color`, `InlayHints`, `FoldingRange`, `SelectionRange`, `CallHierarchy`, `TypeHierarchy`, `LinkedEditingRange`,
`DocumentDropEdit` and `DocumentPasteEdit`, each as `define<Name>Provider`. `extra` holds what the function takes after
the provider: the trigger characters of completions, the legend of semantic tokens, the metadata of code actions. It
is required where VS Code requires it

```ts
import { defineCompletionItemProvider } from "vscode-svelte/entrypoint";

export default defineCompletionItemProvider({
  selector: "markdown",
  createProvider: () => ({ provideCompletionItems: () => [] }),
  extra: ["."]
});
```

The test and comment controllers and the notebook controllers are removed with their tests and results on a swap; the
new code creates them again (see [Host swaps](#host-swaps)). A language server (`defineLanguageClient`) starts in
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
`dev` swaps them, and the files they name, as described under [Contributions](#contributions)

### ES module extensions

`"main": "./out/extension.mjs"` makes `build` write the Node extension host's bundle as an ES module; a `.cjs` `main`
stays CommonJS. VS Code loads ES modules from 1.100, so set `engines.vscode` to `^1.100.0` or later

- Top-level `await` works in `dev` and in `build`. Under a `.cjs` `main`, `build` refuses it, and so does `dev`'s reading
  of declarations
- `import * as vscode from "vscode"` and `import vscode from "vscode"` work, in dependencies too
- `dev` runs the host modules as ES modules whatever `main` is, so changing between `.cjs` and `.mjs` of the same name
  needs no window reload
- The web extension host runs no ES modules: `browser` stays a CommonJS bundle, where top-level `await` fails the build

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
import { defineCommand } from "vscode-svelte/entrypoint";
import { pickValue } from "vscode-svelte/native";

export default defineCommand({
  command: "demo.pick",
  callback: () =>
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
- What `activate` returns is the extension's [`exports`][extensions-api]; see [Public API](#public-api)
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
  [`API.md`](API.md#vscode-sveltewindow)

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
See [`API.md`](API.md#the-rest-of-the-vs-code-api-in-a-page-vscode-sveltevscode).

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

| Component          | Props besides the element's attributes                                                   | Bindable                   |
| ------------------ | ---------------------------------------------------------------------------------------- | -------------------------- |
| `Button`           | `appearance` (`ButtonAppearance`), `label`, `description`, `children`                    |                            |
| `IconButton`       | `label` (required), `description`, `children`: the icon                                  |                            |
| `Checkbox`         | `children`, the label                                                                    | `checked`, `indeterminate` |
| `RadioGroup`       | `label` or `children`, `options` (`Option[]`), `option` snippet                          | `value`                    |
| `SegmentedControl` | `label`, `options` (`Segment[]`), `option` snippet, `onselect`                           | `value`                    |
| `Select`           | `label` or `children`, `hideLabel`, `options`, `icon` snippet, `description`, `error`    | `value`                    |
| `TextField`        | `label` or `children`, `type` (`TextFieldType`), `description`, `error`                  | `value`                    |
| `TreeSelect`       | `label`, `options` (as `Select`'s), `icon` snippet, `onselect`, `search`                 | `value`                    |
| `TextArea`         | `label` or `children`, `hideLabel`, `autoGrow`, `description`, `error`, `rows`           | `value`, `element`         |
| `Menu`             | `label`, `trigger` and `children` snippets, `appearance`, `direction`, `align`           | `open`                     |
| `MenuItem`         | `checked`, `keepOpen`, `label`, `description`, `children`; inside a `Menu`               |                            |
| `Tabs`             | `label`, `tabs` (`TabItem[]`), `panel` and `tab` snippets                                | `selected`                 |
| `Table`            | `columns`, `rows`, `caption` or `children`, `hideCaption`; `heading` and `cell` snippets |                            |
| `Link`             | `href`, `label`, `description`, `children`; takes the font of its text                   |                            |
| `LiveRegion`       | `role` (`LiveRegionRole`), `atomic`, `children`                                          |                            |
| `Badge`            | `children`                                                                               |                            |
| `Divider`          |                                                                                          |                            |
| `ProgressBar`      | `label`, `value` (omit while unknown), `max`                                             |                            |
| `ProgressRing`     | `label`                                                                                  |                            |

`Select`'s `options` take `OptionGroup`s (`{ label, options }`) beside plain options. Where the browser has
customizable selects the list is drawn as VS Code's, and elsewhere it is the system's. The list cannot leave its page: it
takes the room above or below the control and scrolls in it. `--vscode-svelte-select-list-area` (a `position-area`) says
which side it opens on first

### Text children

Write a control's text between its tags, as in HTML, with elements mixed in. In `TextField`, `TextArea`, `Select` and
`RadioGroup` it is the label, and in `Table` the caption; `label` (or `caption`) is the string form. Data-driven items
take a snippet instead: `option` of `RadioGroup` and `SegmentedControl`, `tab` of `Tabs`

```svelte
<TextField bind:value={name}>Name <small>(required)</small></TextField>
<Button><MyIcon /> Create</Button>
```

### Styling

Style a component as you would a plain element: `class`, `style` and other attributes go to the element that draws it
(the `input`, `textarea`, `select` or `button`; a `ProgressBar`'s track). The theme's defaults are in the
`@layer vscode-svelte` CSS layer, so your rules win whatever their specificity: font, colour, caret colour, background,
padding, border, line height, `::placeholder`, `::selection`

```svelte
<TextArea class="reply" label="Reply" />

<style>
  :global(.reply) {
    padding: 8px;
    font-family: var(--vscode-editor-font-family);
    caret-color: var(--vscode-focusBorder);
  }

  :global(.reply::placeholder) {
    font-style: italic;
  }
</style>
```

An element rule of yours reaches the components too, and beats their theme look. To keep a reset off them, write
`button:where(:not(.vscode-svelte-control))`, or put it in a layer declared before `vscode-svelte`

### Accessibility

Every control has an accessible name and the keyboard behaviour of its pattern in the
[WAI-ARIA authoring practices](https://www.w3.org/WAI/ARIA/apg/): `Menu` (menu button), `Tabs` (tab list, arrow keys,
one tab stop), `SegmentedControl` and `RadioGroup` (native radios), `Select` (a native `select`), `TreeSelect` (a button opening a tree view, whose groups open and close; a choice in no group reads as a heading unless its option has `isRow`), `Table` (a captioned table)

- A control with text takes its name from it. One without (an icon) takes `label`, which `IconButton` requires by its type
  (a `Button` takes it too); a `Link`, `Checkbox` and `MenuItem` take `label` too, for text that does
  not say enough ("here"). Give the name without the role: "Close", not "Close button"
- `description` is what is said after the name (`aria-description`); a `TextField`, `TextArea` and `Select` tie theirs
  and their `error` to the control with `aria-describedby`, and an `error` is announced as an alert
- For a hover, use `{@attach tooltip(text)}`, not `title`: it looks as VS Code’s, shows on keyboard focus too, and
  closes with Escape
- `LiveRegion` announces what changes in it without moving the focus: `status` (the default) for a state, `log` for
  messages that are added, `alert` for what cannot wait. Mount it before its content appears, and keep it in the page
  rather than inside what is added and removed
- Focus shows as VS Code's `focusBorder` outline, which a `--vscode-svelte-focus-offset` moves; `forced-colors` and
  `prefers-reduced-motion` are honoured by the progress controls, the segmented control and the menu
- The tests of this package fail when a component has no accessibility sample or a control in one has no name;
  `findUnnamedControls(html)` in `src/testing/components/accessible-names.ts` is the same check for a page's own markup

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
`vscode-svelte-menu-trigger` and `vscode-svelte-menu-item`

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
  make both a `HandoffPseudoterminal` from `vscode-svelte/entrypoint` with the same `handoffVersion`: the old one's
  `handoff()` detaches its listeners and returns its state, such as the child process, and the new one's
  `adopt(state, dimensions)` takes it. Either happens when the new code creates the terminal again
- An edited custom document moves to the new code by handoff when both providers are a `HandoffCustomEditorProvider`
  with the same `handoffVersion` and every edit it fires has an `edit` (a `HandoffEditEvent`): `handoff(document)` returns
  the unsaved state as data, `adopt(uri, state)` makes the new document from it, and `undoEdit` and `redoEdit` apply the
  history made before the swap. Without that, the new provider opens the backup `backupCustomDocument` writes, and the
  old document stays behind it for its undo history. With neither, or with differing versions, the document keeps the
  code that opened it until you close it, and `dev` says so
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

`vscode-svelte.config.ts` in the extension folder is optional. It exports `config` (see `src/shared/config.ts`), every
key optional: `hostConfigFile`, a Vite config of the host modules (`dev` takes its `resolve.alias` and `define`, and refuses plugins; an edit applies without a window reload); `pagesConfigFile`, the webviews' Vite config
(`vite.config.ts` when there is one); `rootAlias` (`true`); `lazyActivation` (`false`, see [Manifest](#manifest)); and `port` (5173), which each extension developed at the same time needs its own.
vscode-svelte sets the pages' Vite `root` to `entrypoints`

| From `vscode-svelte/webview`                                      | What it gives                                                                     |
| ----------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `showPage({ webview, extensionUri, page, isMessage, onMessage })` | Shows a page in a webview and passes on the messages that `isMessage` accepts     |
| `pageHtml({ webview, extensionUri, page })`                       | The page's HTML: the development shell under the loader, the built page otherwise |
| `pageOptions(extensionUri)`                                       | The webview options: scripts on, the built pages as the only local resources      |
| `devPageHtml`, `devPagesOrigin()`                                 | The development shell alone, and the server it loads from                         |

| `build` writes        | From                                        | As                                                                               |
| --------------------- | ------------------------------------------- | -------------------------------------------------------------------------------- |
| The manifest's `main` | The host entrypoints, with `hostConfigFile` | One minified file, CommonJS or an ES module; dependencies bundled, `vscode` kept |
| `out/pages`           | Each `entrypoints/<page>/main.ts`           | `<page>.js` and, when it has styles, `<page>.css`; emptied first                 |

- `<page>.css` gathers the page's styles with those of the modules it shares with other pages
- The built page runs under a strict policy: its script by a fresh nonce, images, fonts, media and `fetch` only from the extension,
  and styles from the extension or inline, which Svelte's `style:` directives and transitions write
- A dependency that needs its own files (a native addon, `.wasm`, prebuilt binaries, or one named in
  `shippedDependencies`) is copied with its dependencies into `out/node_modules` instead. Native files make the VSIX
  platform specific: `vsce package --target <platform>`. [Details and limits](API.md#dependencies-that-need-their-own-files)
- `vsce package --no-dependencies` then packages it; keep `out/` out of `.vscodeignore`

An extension without webviews has no `main.ts` page and needs no configuration

The host modules build on vscode-svelte's own Vite, whatever Vite the extension pins, with the `paths` of
the extension's `tsconfig.json` resolved too, and an extension without webviews needs no Vite; the pages build on the extension's own `vite`

`bun run check`, `bun run test` and `bun run lint` verify this framework

## Localization

`vscode-svelte/i18n` is chrome.i18n for extensions: `_locales/<locale>/messages.json` catalogs, `getMessage`, `__MSG_key__` in `package.json` turned into `package.nls*.json` at build, missing and unused keys failing the build. See `API.md`.

## Contributing

Bug reports and pull requests are welcome: see [`CONTRIBUTING.md`](CONTRIBUTING.md). Report a security problem
privately, as [`SECURITY.md`](SECURITY.md) says

## License

[Apache-2.0](LICENSE). If you redistribute it, include the credit in [`NOTICE`](NOTICE)
