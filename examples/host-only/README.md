# Host Only

An extension without webviews: it has no `vscode-svelte.config.ts` and no pages, and the installed loader
swaps every host edit by itself; `bun run dev` is only for manifest, dependency and configuration changes

## Try it

1. Open a file with `TODO` or `FIXME` comments: they are highlighted, and the status bar (left side) counts them
2. Select the count, or run `Host Only: Go to Next TODO`, to step through them
3. In `utils/todo-decorations.ts`, change `fontWeight: "bold"` to `fontStyle: "italic"` and save: the swap disposes the
   old decoration type with its highlights, and the new code redraws every visible editor at once, since it draws in
   `activate` rather than waiting for the next edit

| File                        | Holds                                   |
| --------------------------- | --------------------------------------- |
| `utils/todos.ts`            | Finding TODOs in a text; no VS Code API |
| `utils/todo-decorations.ts` | The highlights of every visible editor  |
| `utils/todo-status.ts`      | The status bar count                    |
| `utils/next-todo.ts`        | The command                             |

`../README.md` explains how to run it
