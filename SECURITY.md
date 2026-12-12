# Security policy

## Supported versions

vscode-svelte is pre-1.0: only the latest `0.x` release receives fixes

## Reporting a vulnerability

Do not open a public issue. Report it privately through GitHub's security advisories:
<https://github.com/avi12/vscode-svelte/security/advisories/new>

Expect an acknowledgement within a week

## Scope

`vscode-svelte dev` serves your extension's code from your own machine and runs it inside your VS Code. Anything that
lets another machine or a web page read or change that code is in scope, including the token-protected `remote` access
