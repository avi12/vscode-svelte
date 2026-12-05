//! The `vscode-hot` binary: the dev server of a VS Code extension's host modules, which is
//! `hot-core` behind its command line and the profile of the extension host. It speaks to the
//! loader over stdin and stdout, as the core's `PROTOCOL.md` describes.
//!
//! To the core's command line it adds a `--watch` for each source folder outside the extension,
//! and takes `--settings-changed <line>`: the line it prints on stderr once the extension's
//! settings differ, at which the loader starts a fresh server.

use std::process::ExitCode;

mod settings;

/// The core's flag that names vscode-svelte's own sources, watched when they are linked.
const FRAMEWORK: &str = "--framework";

fn main() -> ExitCode {
    let mut arguments: Vec<_> = std::env::args_os().skip(1).collect();
    // Alive as long as the server, which is what keeps it watching
    let _settings = settings::take(&mut arguments);
    let arguments = vscode_sources::watching_sources(arguments, Some(FRAMEWORK));
    hot_core::run("vscode-hot", vscode_hot::extension_host(), arguments)
}
