# Publishing

`vscode-svelte publish` builds the extension, packages it, and publishes it to the VS Code Marketplace, to Open VSX, or
to both.

```sh
vscode-svelte publish                                        # Marketplace, for this machine
vscode-svelte publish --registry openvsx                     # Open VSX only
vscode-svelte publish --registry both --target win32-x64 linux-x64 darwin-arm64 web
```

## Registries

| `--registry`  | Runs                                 | Credential                          |
| ------------- | ------------------------------------ | ----------------------------------- |
| `marketplace` | `vsce publish` (default)             | what `vsce` uses: `vsce login`      |
| `openvsx`     | `ovsx publish <vsix>`                | the `OVSX_PAT` environment variable |
| `both`        | the Marketplace first, then Open VSX | both of the above                   |

- Create the Open VSX token at <https://open-vsx.org/user-settings/tokens>, and claim your publisher namespace once with
  `ovsx create-namespace <publisher>`
- `ovsx` reads `OVSX_PAT` itself. `publish` only checks that it is set, before it packages anything, and never reads,
  passes or logs its value
- The VSIX is packaged once per target and the same file goes to every registry
- `--pre-release` and `--skip-duplicate` go to both; every other argument is `vsce`'s own

## Targets

`--target` takes one or more targets. Each gets its own VSIX, built in the order given, and published to every
registry before the next one starts; the first failure stops the run.

- A platform target (`win32-x64`, `linux-arm64`, `darwin-arm64`, ...) is a `vsce package --target` VSIX. Only the
  installed platform's native binaries are in `node_modules`, so build and publish each platform on that platform
- `web` is a VSIX for the web extension host only: `vsce package --target web`
- One `--target` with the Marketplace is a plain `vsce publish --target`

## Where the decisions are

`vscode-dev plan publish` (`tooling/crates/vscode-dev/src/plan/publication.rs`) reads the arguments and answers the
runs and their order. `src/commands/publish/` only spawns them and adds the TypeScript server plugins to each VSIX.
Tests fake the runner, so none touches the network or a token.
