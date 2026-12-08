# Markdown Badges

An ES module extension (`main` is `out/extension.mjs`) with no webviews: a plugin for the built-in Markdown preview and
a public API for other extensions

## Try it

1. Open `samples/release-notes.md` and its preview (`Ctrl+Shift+V`): `[!NEW]` and the like show as badges
2. In `utils/badges.ts`, change a badge's text and save: the open preview refreshes with the new plugin
3. `bun run test:vscode` runs `test/index.ts` in a downloaded VS Code with `samples/` open, never touching your own

| File                            | Shows                                                                                |
| ------------------------------- | ------------------------------------------------------------------------------------ |
| `entrypoints/preview-plugin.ts` | `extendMarkdownIt`, returned from `activate`                                         |
| `entrypoints/public-api.ts`     | A second entrypoint's return value, merged into the extension's `exports`            |
| `utils/api.ts`                  | Top-level `await`, allowed by the `.mjs` `main`                                      |
| `vscode-svelte.config.ts`       | `lazyActivation`: `dev` activates by events, from the second window after installing |
| `test/index.ts`                 | TypeScript integration tests that open a workspace                                   |

`../README.md` explains how to run it
