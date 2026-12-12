# Terminal Lab

A command opens a terminal running an agent CLI (`claude` unless `terminalLab.command` says otherwise), and a shortcut
types a reference to the selected lines into its prompt, the way the Claude Code extension does

## Try it

1. Run **Terminal Lab: Open Agent Terminal**: a terminal named `Agent` opens, running the configured command
2. Select some lines in a file and press `Ctrl+Alt+K` (`Cmd+Alt+K` on macOS): `@src/app.ts#L10-20 ` lands in the
   prompt, not submitted
3. Edit `utils/agent.ts` and save: the terminal keeps running, and the new code finds it by name

On vscode.dev there is no terminal process, so the command shows a `TerminalUnavailableError`

`../README.md` explains how to run it
