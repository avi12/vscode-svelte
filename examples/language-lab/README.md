# Language Lab

Language features for a small language the extension contributes, `*.flags` files of `name = on | off` lines:
completions, hovers, diagnostics, quick fixes, CodeLens and previews inside the editor

## Try it

1. Open `samples/app.flags`: three problems are underlined (see the Problems panel)
2. Put the cursor on `betaSerch` and press `Ctrl+.`: change it to `betaSearch`
3. On a new line press `Ctrl+Space` for the flags not set yet, then pick a value
4. Hover over a flag's name, and select **Turn off** above one
5. Each known flag has an icon before it, and each value a square of its state (`entrypoints/previews.ts`)
6. In `utils/flags.ts`, change a description and add a flag to `KNOWN_FLAGS`, then save: the swap re-registers every
   provider, and the open file's problems are reported again at once

| File                             | Holds                                 |
| -------------------------------- | ------------------------------------- |
| `utils/flags.ts`                 | The language: known flags and parsing |
| `utils/document-flags.ts`        | A document's flags as ranges          |
| `utils/providers/completions.ts` | Completions of names and values       |
| `utils/providers/hovers.ts`      | Hovers                                |
| `utils/providers/diagnostics.ts` | The problems                          |
| `utils/providers/quick-fixes.ts` | The code actions that fix them        |
| `utils/providers/code-lenses.ts` | The CodeLens and the command it runs  |

`entrypoints/flag-hints.tsplugin.ts` is a TypeScript server plugin: in a TypeScript file, `Ctrl+Space` inside a string
also offers the known flags. Edit it, or `KNOWN_FLAGS`, and the next completion has it

`../README.md` explains how to run it
