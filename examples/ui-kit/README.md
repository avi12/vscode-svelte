# UI Kit

A webview view (the UI Kit icon in the activity bar) of every component of `vscode-svelte/components`, and buttons
for the native UI its page calls through `vscode-svelte/window`

## Try it

1. Under **Native UI**, select **Quick pick**: VS Code's own picker opens and the page shows the choice
2. Select **Read clipboard**: the host refuses it, since the view's allowance leaves it out
3. In `utils/controls-view.ts`, add `"env.clipboard.readText"` to `allow.methods`, save and select it again

| File                                 | Holds                                            |
| ------------------------------------ | ------------------------------------------------ |
| `utils/controls-view.ts`             | The view, and what its page may ask of VS Code   |
| `entrypoints/controls/index.ts`      | Registers the view and the `uiKit.greet` command |
| `entrypoints/controls/*Panel.svelte` | One tab each: forms, native UI and status        |

`../README.md` explains how to run it
