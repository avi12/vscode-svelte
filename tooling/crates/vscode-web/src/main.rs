//! The `vscode-web` binary: the dev server of a VS Code extension's webview pages, which is
//! `web-hot`, watching the extension's sources outside its folder too.

use std::process::ExitCode;

fn main() -> ExitCode {
    let arguments = std::env::args_os().skip(1).collect();
    web_hot::run(
        "vscode-web",
        vscode_sources::watching_sources(arguments, None),
    )
}
