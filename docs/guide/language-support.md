# Which JavaScript and CSS you can use

Write the newest JavaScript, with every finished proposal, and the newest CSS. What an older VS Code lacks is compiled
or polyfilled where that is possible. The [support table](language-support-table.md) says for each feature which VS Code
has it, and what the framework does for the others.

## The oldest VS Code decides

`engines.vscode` in `package.json` names the oldest VS Code that installs your extension, and with it the oldest engine
that runs your code. For `^1.105.0`:

| Code                                                          | Runs on                           | In VS Code 1.105                |
| ------------------------------------------------------------- | --------------------------------- | ------------------------------- |
| Pages and their CSS                                           | the Chromium of VS Code's window  | Chromium 138                    |
| The extension host on the user's own machine                  | the same Chromium's V8, with Node | V8 of Chromium 138, Node 22.19  |
| The extension host of a remote window (WSL, SSH, a container) | a plain Node, whose V8 is older   | V8 of Chrome 124, Node 22.19    |
| The web extension host on vscode.dev                          | the browser that it is open in    | Chrome, Edge, Firefox or Safari |

- A higher `engines.vscode` drops the oldest engines. From `^1.123.0` on, every host has Node 24
- `"extensionKind": ["ui"]` keeps the extension on the user's own machine, so the older V8 of a remote window no longer
  counts
- `dev` runs in your own VS Code, which is likely newer than the oldest one. A feature that works there may be missing
  for a user, so look in the table, and read what `build` prints

## What the framework does

| Feature                                    | In `dev` and after `build`                                                                                                                                                                                                                                                    |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `using`, `await using`                     | `build` compiles them, and so does `dev` in a remote window before 1.123. Every other VS Code has them                                                                                                                                                                        |
| `import … with { type: "text" }`           | Compiled, in hosts, pages, workers and `vscode-svelte.config.ts`                                                                                                                                                                                                              |
| Missing APIs: `Temporal`, `Iterator.zip` … | [Polyfilled](../../API.md#the-latest-javascript-vscode-sveltees), only those your code uses and an engine lacks                                                                                                                                                               |
| Top-level `await`, `import.meta`           | Work in every bundle but a TypeScript server plugin, see [ES module extensions](extension-kinds.md)                                                                                                                                                                           |
| `/(?i:a)/`, `/(?<year>…)\|(?<year>…)/`     | As you wrote them. A remote window before 1.123 throws where one is used, and Safari before 26 (vscode.dev) where the first is: `build` names each, and `dev` does in such a remote window                                                                                    |
| `Intl.DurationFormat`, `getWeekInfo()` …   | As you wrote them. A remote window before 1.123 lacks them, and `build` warns                                                                                                                                                                                                 |
| The `name` of a class or function          | `build` keeps it in every bundle, minified or not, so `error.name` and a registry by class name read as in `dev`. `output.keepNames: false` in your Vite config gives it up, for bundles 2 to 3 % smaller                                                                     |
| A class field: `name;`, `size = 1`         | Defined as JavaScript does it, also where `tsconfig.json` names no `target`. An older `target`, or `useDefineForClassFields: false`, counts as it does for TypeScript in what `build` writes; `dev` runs a host module that no Vite plugin sees with the fields of JavaScript |
| `SharedArrayBuffer`                        | The extension host has it. A page has none, as VS Code does not isolate webviews from other origins: post an `ArrayBuffer`, which can be transferred. Only a VS Code its user starts with `--enable-coi` has it in pages                                                      |
| `import defer`                             | A page runs the module at once, as a plain `import` does, and so does `build`, which warns. A component refuses it                                                                                                                                                            |
| Decorators: `@logged run() { … }`          | As you wrote them, and no engine takes them yet: the script does not parse, and `build` does not say so. TypeScript's older ones compile with `experimentalDecorators` in `tsconfig.json`                                                                                     |
| CSS                                        | As you wrote it, so a feature works from the first VS Code that has it. Wrap a newer one in `@supports`                                                                                                                                                                       |

### `using` in a component

`using` works in a component's functions and effects, in `<script module>` and in `.svelte.ts` modules. At the top level
of a component's own `<script>` it is an error: the resource would be closed as soon as the component is set up, not when
it goes away. Close it in an effect:

```svelte
<script lang="ts">
  $effect(() => {
    const watcher = openWatcher();
    return () => watcher[Symbol.dispose]();
  });
</script>
```

`svelte-check` and the Svelte extension of VS Code start your Svelte in a process of their own, which loads your
`vite.config.ts` first. The second plugin here has them take and refuse the same; a project of `vscode-svelte init` has it:

```ts
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { defineConfig } from "vite";
import { latestSyntax } from "vscode-svelte/vite";

export default defineConfig({
  plugins: [svelte(), latestSyntax()]
});
```

## Types

A project of `vscode-svelte init` has these. In an older one:

| What to set                                                                 | Why                                                                                                                                                                                                                            |
| --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `"typescript": "^6.0.3"`                                                    | 5.9 knows neither `Temporal` nor `getOrInsert`                                                                                                                                                                                 |
| `"vscode-svelte/es"` in `types`, of the hosts and of the pages              | The types of the newest APIs, and of files imported as text: `.txt`, `.md`, `.html`, `.sql`, `.csv`, `.yaml`, `.toml`, `.xml`, `.graphql`, `.glsl`, `.wgsl` and the like                                                       |
| `"vite/client"` in the `types` of the pages                                 | The types of `import "./page.css"`, `?inline`, `?url` and `.module.css`                                                                                                                                                        |
| `svelte-check --diagnostic-sources "js,svelte"`                             | Its CSS parser is behind Chromium: it refuses `attr(data-c type(<color>))` and does not know `@function`, `if()` or `style()` ranges. In the editor, `"svelte.plugin.css.diagnostics.enable": false` turns the same errors off |
| `"@types/node": "^22"` while `engines.vscode` allows a VS Code before 1.123 | An API of a newer Node passes the type check and throws there. `build` and `dev` warn of newer types                                                                                                                           |

TypeScript refuses `this.#next?.#name` (TS18030), which runs everywhere: test the object first. It types `import text
from "./data.json" with { type: "text" }` as the module, too: import `./data.json?raw`, which means the same.

`import sheet from "./page.css" with { type: "css" }` gives a `CSSStyleSheet`, but TypeScript types an import by its file
name alone, so write `sheet as CSSStyleSheet`.

## Limits of other tools, and what to write instead

### CSS in a component's `<style>`

Svelte reads this CSS itself and does not know all of it. The same rule in a `.css` file that the component imports always
works.

| You write                                                        | What happens                                        | Write instead                             |
| ---------------------------------------------------------------- | --------------------------------------------------- | ----------------------------------------- |
| `@scope (.card) { & p { … } }` or `{ > p { … } }`                | An error                                            | `:scope p` or `:scope > p`                |
| `--theme: { a: b }`, `--list({1px, 2px})`                        | An error                                            | The rule in a `.css` file                 |
| `width: if(style(--wide: 1): 9px;)`                              | An error                                            | No `;` before the closing parenthesis     |
| `:lang("en")`                                                    | An error                                            | `:lang(en)`                               |
| `@keyframes spin` that only `var()`, `if()` or `@function` names | Svelte renames the keyframes only, so nothing moves | `@keyframes -global-spin`, used as `spin` |

### CSS files

| You write                                                          | What happens                                                                           | Write instead                                     |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------- | ------------------------------------------------- |
| `@import "./card.css" scope((.card))`                              | The rules never match                                                                  | `@scope (.card) { … }` inside `card.css`          |
| `@import url("https://…")`                                         | A webview never loads it, and `build` says so                                          | The file in your extension                        |
| `background: URL("./a.svg")`, in capitals                          | The address stays as it is, and the file does not ship                                 | `url("./a.svg")`                                  |
| `url("./it\'s.svg")`, `url(./a\(1\).svg)`: an escape in an address | The file does not ship, or the rule is lost                                            | `url("./it's.svg")`, or another name for the file |
| `@import "./a.css"` in two places                                  | It counts at the first, where a browser takes the last                                 | One import, at the last place                     |
| `@import "./empty.css" layer(first)` of an empty file              | The layer `first` gets no place                                                        | `@layer first;` ahead of the imports              |
| `import href from "./a.css?url"`                                   | `dev` serves the file as it is, so `url("@/a.svg")` and a package's file are not found | `url("./a.svg")` in that file                     |

VS Code's own CSS editor underlines `attr(data-w type(<length>))`, `url("a.svg" cross-origin(anonymous))` and
`:heading(1, 2)`. Its parser does not know them yet; a page takes each from the VS Code that the table names.

### CSS modules (`.module.css`)

`dev` takes these. After `build` they fail, as plugins inside Vite misread them.

| You write                                                           | What happens                                                        | Write instead                                      |
| ------------------------------------------------------------------- | ------------------------------------------------------------------- | -------------------------------------------------- |
| `@font-palette-values --p { … }`, `@font-feature-values Mine { … }` | The rule is gone, and `--p` and `Mine` are blanks in the whole file | That rule in a `.css` file                         |
| `animation: spin auto linear`                                       | `auto` is taken for the name of keyframes, so nothing moves         | `animation: spin linear; animation-duration: auto` |

### Config files

- Vite reads the Vite config of the pages and of the hosts, and imports only a `.txt` file as text there. Read another
  one with `readFileSync`
- `vscode-svelte.config.ts` has every API that is polyfilled, `Temporal` among them, whatever Node you run the command
  line on
- `vscode-svelte.config.ts` is read by Node, which does not parse `using` in the head of a classic loop,
  `for (using file = open(); …; …)`. Write it before the loop, in a block

### `using` in the head of a loop

`for (using file = open(), …; …; …)` closes its resources after every turn, not once at the end, when a function is
written anywhere in the loop, a `[Symbol.dispose]() { … }` in its head included. That is a mistake of V8, in Chrome 136,
138 and 146 alike. `build` compiles `using`, so a built extension is right, but `dev` leaves it to your VS Code. Write it
before the loop, in a block.

## Licenses of the polyfills

A bundle that gets one of these holds its code. `build` puts the license ahead of it, as a comment that minifiers keep.

| Polyfill       | Package                               | License |
| -------------- | ------------------------------------- | ------- |
| `Temporal`     | `temporal-polyfill`, `temporal-utils` | MIT     |
| `Float16Array` | `@petamoriken/float16`                | MIT     |

The others are vscode-svelte's own.
