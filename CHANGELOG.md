# Changelog

All notable changes to this project are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project follows [Semantic Versioning](https://semver.org/)

## [Unreleased]

### Security

- Every `vite` range is `^8.4.3` or newer (the package, the examples and the `init` template), so a version with CVE-2026-140097 (remote code execution through `__vite-browser-external`, fixed in 8.3.7) cannot satisfy it

## [0.0.1]

### Added

- First release: live development for VS Code extensions with Svelte webviews, the `vscode-svelte` command line
  (`init`, `dev`, `build`, `zip`, `submit`, `check`, `install`, `test`) and the file-based entrypoints of
  `vscode-svelte/entrypoints`
- One npm package: the first command that needs the prebuilt dev servers fetches those of the machine's platform from the GitHub
  release of the same version (no install script), verified by the sha256 in `binaries.json`; `vscode-svelte fetch` does it ahead
- `migrations.json`, which `svelte-fw-migrate` reads to move an extension to these names

[Unreleased]: https://github.com/avi12/vscode-svelte/compare/v0.0.1...HEAD
[0.0.1]: https://github.com/avi12/vscode-svelte/releases/tag/v0.0.1
