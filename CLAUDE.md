# vscode-svelte

- Bun only: `bun.lock` is the lockfile; the examples are Bun workspaces (`examples/*`)
- Gates after each change: `bun run check` (tsc), `bun run test` (`node --test`), `bun run lint` (`avi12-lint`: oxfmt,
  oxlint, ESLint for Svelte templates, stylelint; the shared setup is `avi12/lint-config` v0.13.1, so fix the code,
  never the rules), `bun run fallow` dead-code audit; `bun run lint:fix` applies the fixers
- The examples: `bun run check` and `bun run build` in each folder under `examples/`
- `src/` runs in Node without a bundler, so its imports stay relative (`./x.ts`); a `../` import is banned, and a test
  outside `src/` derives a path from its own URL instead
- The host modules run and build on this package's own Vite with tsconfig `paths` resolved; the pages on the
  extension's Vite. An example maps `@/*` to its own root in `tsconfig.json`, and its pages config sets
  `resolve.tsconfigPaths`

Exemptions live in config with a reason, never as a disable comment:

- `.oxlintrc.json`:
  - `naming/convention` allows `_watch`: VS Code's undocumented flag on a contributed theme, spelled so
  - `src/runtime/**/*.cjs` may `require`: VS Code loads an extension's `main` as CommonJS, and the runtime is copied
    beside it and required from there
  - `src/cli.ts` turns `house/tree-shaking` off: it is the bin entry, so importing it runs it (`sideEffects` lists it)
  - `src/runtime/live/fake-vscode.ts` turns `house/positional-parameters` off: its fake `commands` namespace mirrors VS
    Code's positional `registerCommand(id, callback)` and `executeCommand(id, ...args)`
- `.stylelintrc.json` lets `custom-property-pattern` accept `--vscode-*`: VS Code names its theme variables in
  camelCase
- `.fallowrc.json` names the entries the framework loads by convention (`vscode-svelte.config.ts`,
  `pages/*/main.ts`, the runtime), ignores `postcss-html` (stylelint loads it for Svelte) and `vscode-svelte` (the
  examples run its CLI by path)
