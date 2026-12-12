# Terminals

`vscode-svelte/native` opens terminals from plain data and finds them again by name, which is what an agent CLI
integration needs: a command opens a terminal running `claude` (or any program), and a shortcut types a reference to the
editor's selection into its prompt

```ts
import { createTerminal, selectionReference } from "vscode-svelte/native";

const agent = createTerminal({ name: "Agent", command: "claude", icon: "$(sparkle)" });
agent.show();
// Bound to a key with `when: "editorTextFocus && editorHasSelection"`
agent.sendText(`${selectionReference()} `, { shouldExecute: false, isBracketedPaste: true });
```

## The terminal

`createTerminal(spec)` takes `name`, and optionally `command` with `args` (run in place of the shell), `cwd`, `env`,
`icon` (the icon model the gutter and title bar take: `"$(name)"`, `{ codicon, color }`, `{ svg }`, an absolute path)
and `place` (`TerminalPlace.PANEL` or `TerminalPlace.EDITOR`). The spec is checked with zod at the call

When a terminal of that name is still running, it is returned instead of a second (`isReused` is `true`), so running a
command twice shows one terminal. `findTerminal(name)` finds it without opening one

The handle:

| Member                                                  | Does                                                                          |
| ------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `show({ shouldKeepFocus? })`                            | shows it; `shouldKeepFocus` leaves the focus in the editor                    |
| `sendText(text, { shouldExecute?, isBracketedPaste? })` | types `text`; Enter unless `shouldExecute: false`; a bracketed paste for TUIs |
| `onExit(listener)`                                      | the exit code once it closes (`undefined` when the user closed it)            |
| `dispose()`                                             | closes it                                                                     |
| `terminal`                                              | VS Code's own `Terminal`, for the rest                                        |

## Selections

`selectionText()` is the active editor's selected text, `undefined` when nothing is selected.
`selectionReference({ format? })` is the selection as `@src/app.ts#L10-20` (`@src/app.ts#L10` for one line), with the
path relative to its workspace folder; a selection that ends at the start of a line leaves that line out. `format`
takes a `SelectionSpan` (`path`, `startLine`, `endLine`, 1-based) and returns the text, for an agent that reads another
form; `defaultReferenceFormat` is the one above

## Hot swaps

VS Code owns a terminal, not the code that opened it, so a hot swap never closes one: the new code calls
`createTerminal` or `findTerminal` with the same name and gets the running terminal. In `dev`, the runtime also keeps
the terminals of `window.createTerminal` across swaps (a pseudoterminal moves to the new code's). A process the
extension runs itself, outside a terminal, is kept with `holdResource` (`Continuity.KEEP`)

## What VS Code does not offer

- Output as it is written: `window.onDidWriteTerminalData` is a proposed API (`terminalDataWriteEvent`), which a
  Marketplace extension cannot use. Shell integration (`onDidEndTerminalShellExecution`, `execution.read()`) reads the
  output of commands run through `terminal.shellIntegration.executeCommand` in a shell, not of a program run as the
  terminal's process, so there is no `onData`
- Bracketed paste has no VS Code option: `isBracketedPaste` sends the paste's escape sequences itself
- vscode.dev and github.dev run no processes: `createTerminal` throws `TerminalUnavailableError` there, and
  `isTerminalAvailable()` tells first

The `terminal-lab` example opens a configurable agent terminal and sends the selection to it with `Ctrl+Alt+K`
