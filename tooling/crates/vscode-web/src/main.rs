//! The `vscode-web` binary: the dev server of a VS Code extension's webview pages, which is
//! `web-hot`, watching the extension's sources outside its folder too. Given `await-scopes`, it is
//! instead the service with which the dev bridge rewrites the host modules of a web extension host.

mod scopes;
mod service;

use std::ffi::OsString;
use std::process::ExitCode;

/// The first argument that makes this the service of the dev bridge.
const AWAIT_SCOPES_COMMAND: &str = "await-scopes";

fn main() -> ExitCode {
    let arguments: Vec<OsString> = std::env::args_os().skip(1).collect();
    if arguments
        .first()
        .is_some_and(|first| first == AWAIT_SCOPES_COMMAND)
    {
        return serve_scopes();
    }

    web_hot::run(
        "vscode-web",
        vscode_sources::watching_sources(arguments, None),
    )
}

fn serve_scopes() -> ExitCode {
    match service::serve(std::io::stdin().lock(), std::io::stdout().lock()) {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("vscode-web: {error}");
            ExitCode::FAILURE
        }
    }
}
