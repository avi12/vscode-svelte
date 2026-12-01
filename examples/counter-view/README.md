# Counter View

A Svelte counter in a sidebar webview view (the Counter icon in the activity bar)
The host keeps the count in the workspace state and the page only shows it: the page asks for it when it mounts and
again after every host swap (`onHostSwap` from `vscode-svelte/page`)

## Try it

1. Select **Add step**, or the + in the view's title bar (the `Counter View: Increment` command)
2. Set **Step** to 5
3. In `utils/counter-view.ts`, change `counter.add(message.by)` to `counter.add(message.by * 10)` and save
4. The loader swaps the module: the page is not reloaded, so Step still reads 5 and the swap count goes up; the next
   **Add step** adds 50

| File                             | Holds                                                            |
| -------------------------------- | ---------------------------------------------------------------- |
| `utils/counter.ts`               | The authoritative count and its change event                     |
| `utils/counter-view.ts`          | The webview view: the page shell and the answers to its messages |
| `utils/messages.ts`              | The message names and the largest step                           |
| `utils/protocol.ts`              | The message schemas and guards                                   |
| `entrypoints/counter/App.svelte` | The page                                                         |
| `entrypoints/counter/main.ts`    | The page's typed, validated link to the host                     |

`../README.md` explains how to run it
