# Contributions, the manifest and publishing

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

`vscode-svelte submit [-- <vsce arguments>]` builds, then runs `vsce publish --no-dependencies`; authentication is
`vsce`'s own (`vsce login` or `VSCE_PAT`)

In development, errors from host modules name the source file, line and column (under `dev --web`,
the line of the compiled code). For the built extension, and for `vscode:uninstall` scripts and minifying, see
[`API.md`](../../API.md#what-build-leaves-to-hostconfigfile)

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
export default defineBackground({
  main: () => ({ extendMarkdownIt: md => md.use(plugin) })
});
```

`dev` swaps an edited plugin and refreshes the open previews, as it does when you add or remove the contribution: the
installed copy always holds it, and keeps the preview's parser as it is while your manifest does not.
