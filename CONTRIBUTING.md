# Contributing to vscode-svelte

## Set up

You need:

- [Bun](https://bun.sh)
- Node 24 or newer
- [Rust](https://rustup.rs)
- VS Code, with its `code` command
- Two repositories checked out beside this one: `intellij-svelte` (the dev
  server core) and [`pade`](https://github.com/avi12/pade)

```sh
bun install
bun run dev counter-view   # develop against an example
```

Use Bun only. `bun.lock` is the one lockfile

## Before you send a change

| Command             | What it checks                                      |
| ------------------- | --------------------------------------------------- |
| `bun run check`     | Types, Svelte diagnostics, generated API tables     |
| `bun run test`      | The test suite                                      |
| `bun run lint`      | Formatting and lint rules; `bun run lint:fix` fixes |
| `bun run lint:size` | No file over 500 lines of non-test code             |
| `bun run lint:rust` | `cargo fmt` and Clippy on `tooling/`                |
| `bun run fallow`    | Dead code and duplication                           |

After a change that affects an example, run `bun run check` and `bun run build` in its folder under `examples/`

On Windows, `bun run matrix` edits one thing of each kind in a real VS Code, on a hidden desktop, and checks that each
swaps in place. Run it after changing the dev loop or the loader. It needs
[`ext-dev-server`](https://github.com/avi12/ext-dev-server) checked out beside this repository

## Rules

- **Nothing reloads.** An edit never reloads a window, restarts the extension host or reloads an open page. If VS Code
  cannot apply something live, `dev` says what is pending
- **Fix the code, not the lint rule.** An exception goes in a config file, for one path, with its reason in
  [`CLAUDE.md`](CLAUDE.md). No disable comments
- **TypeScript only.** The JavaScript VS Code runs is generated
- **Never edit a `*.generated.ts` file.** Change the generator and run `bun run gen:api`
- A change in behavior comes with a test, and with the matching lines in the [guides](docs/guide) and
  [`API.md`](API.md)

[`CLAUDE.md`](CLAUDE.md) has the full coding rules, and [`docs/architecture.md`](docs/architecture.md) explains how the
parts fit

## Commits and pull requests

- Branch from `main`
- One logical change per commit, with a message that says what and why, such as `fix(web): keep a font's query string`
- In the pull request, say what changed and how you checked it

## Reporting

Open an issue for a bug or an idea. For a security problem, follow [`SECURITY.md`](SECURITY.md) instead

Contributions are licensed under [Apache-2.0](LICENSE)
