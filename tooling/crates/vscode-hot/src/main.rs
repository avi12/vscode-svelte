//! The `vscode-hot` binary: the dev server of a VS Code extension's host modules, which is
//! `hot-core` behind its command line and the profile of the extension host. It speaks to the
//! loader over stdin and stdout, as the core's `PROTOCOL.md` describes.
//!
//! To the core's command line it adds a `--watch` for each source folder outside the extension,
//! and takes `--settings-changed <line>`: the line it prints on stderr once the extension's
//! settings differ, at which the loader starts a fresh server; and `--compile-scripts`, with which
//! the loader compiles every script, as it must when the host Vite config has plugins; and `--web`,
//! with which dependencies resolve for a web extension host. The loader also passes `--protocol <n>`
//! first, which must be the one this binary was built with.

use std::ffi::OsString;
use std::process::ExitCode;

mod protocol;
mod settings;

/// The core's flag that names vscode-svelte's own sources, watched when they are linked.
const FRAMEWORK: &str = "--framework";
const COMPILE_SCRIPTS: &str = "--compile-scripts";

/// Takes `flag` out of `arguments`; whether it was there.
fn take_flag(arguments: &mut Vec<OsString>, flag: &str) -> bool {
    let Some(position) = arguments.iter().position(|found| found == flag) else {
        return false;
    };
    arguments.remove(position);
    true
}

/// Takes `flag` and the value that follows it out of `arguments`; nothing when either is missing.
fn take_value(arguments: &mut Vec<OsString>, flag: &str) -> Option<OsString> {
    let position = arguments.iter().position(|found| found == flag)?;
    let value = arguments.get(position + 1)?.clone();
    arguments.drain(position..=position + 1);
    Some(value)
}

fn main() -> ExitCode {
    let mut arguments: Vec<_> = std::env::args_os().skip(1).collect();
    if let Err(reason) = protocol::take(&mut arguments) {
        eprintln!("{reason}");
        return ExitCode::FAILURE;
    }
    // Alive as long as the server, which is what keeps it watching
    let _settings = settings::take(&mut arguments);
    let mut profile = if take_flag(&mut arguments, vscode_sources::WEB_FLAG) {
        vscode_hot::web_extension_host()
    } else {
        vscode_hot::extension_host()
    };
    if take_flag(&mut arguments, COMPILE_SCRIPTS) {
        profile = vscode_hot::compiling_scripts(profile);
    }
    let arguments = vscode_sources::watching_sources(arguments, Some(FRAMEWORK));
    hot_core::run("vscode-hot", profile, arguments)
}
