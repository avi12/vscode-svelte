# Web APIs and hot swaps of requests, timers and graphics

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
through `preprocess` in `svelte.config.js` alone. See [the dev server](../../API.md#the-dev-server).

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

A swapped host module starts over. `swapMemory(name)` of `vscode-svelte/entrypoints` keeps plain data for the next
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
- `startWorker(url)`: a module worker from `new URL("./x.worker.ts", import.meta.url)`, which a webview cannot start
  from another origin directly. It is bundled into one script: it may be TypeScript, import other files and
  packages, and `await` at the top level. It loads none of the extension's files at run time, so the page fetches them
  for it

Shaders come in with `?raw`, textures and models with `?url`, and WebAssembly compiles under the page's policy.
`examples/graphics` spins a WebGL cube and draws a chart that both keep running while you edit them.

## Web requests across hot swaps

In `dev`, the bare `fetch` of a host module goes through `vscode-relay`, a Rust process the loader starts with the
first request and keeps while it lives. A hot swap neither cancels nor resends a request in flight:

- When the next version of the same entrypoint asks for the same thing while the request is in flight, or before its
  response was consumed, it gets that response. Within one version every request is sent, and a consumed response is
  gone: nothing is cached
- A request the swapped-out version aborts while or after it is torn down goes on, for the next version to take
- A [`defineRequest`](../../API.md#web-requests) entrypoint gets its responses without anything asking again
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
