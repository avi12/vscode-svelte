//! The `vscode-dev` binary, the long running part of `vscode-svelte dev`. It watches the extension,
//! keeps the installed copy up to date and the pages served, and never reloads a window or restarts
//! the extension host. What needs `JavaScript` runs in a Node process that ends with its answer.
//!
//! `vscode-dev [--extensions-dir <folder>]` develops the extension in the current folder, and
//! `vscode-dev --web` serves it to a web extension host;
//! `vscode-dev start <example or folder>` first does what a fresh clone needs;
//! `vscode-dev install` points the installed copy at the sources once;
//! `vscode-dev compile runtime [--clean]` writes the runtime's `.cjs` beside its `.ts`, or removes them;
//! `vscode-dev gen api [--check]` writes the API tables from `@types/vscode`, or fails on drift;
//! `vscode-dev parity [--check]` writes `PARITY.md` from the API mapping, or fails on drift;
//! `vscode-dev support [--check]` writes the guide's table of what each VS Code supports, or fails on drift;
//! `vscode-dev check <manifest|i18n>` prints what is wrong with the extension, and
//! `vscode-dev check entries --entrypoints <folder>` its entrypoints beside the host modules.
//! `vscode-dev build <manifest|ship>` runs a step of `build` that `vscode-build` holds.
//! The one-shot commands `create`, `vsix`, `file-size`, `pack` and `release` are `vscode-scaffold`'s.

use std::process::ExitCode;

use crate::command::Mode;
use crate::support::error::{Error, Result};

mod check;
mod command;
mod install;
mod plan;
mod reports;
mod servers;
mod session;
mod support;
mod tasks;
mod watching;

fn run() -> Result<()> {
    let options = command::parse(std::env::args_os().skip(1))?;
    match options.mode {
        Mode::Develop => session::develop(options),
        Mode::Install => install::install_once(&options),
        Mode::CompileRuntime(mode) => install::compile_runtime_command(mode),
        Mode::GenApi(mode) => {
            let count = vscode_api::run(&options.root, mode).map_err(Error::Api)?;
            println!("{count} files of the API surface");
            Ok(())
        }
        Mode::SyncI18n => {
            let written = check::i18n::sync::run(&options.root)?;
            let files: Vec<_> = written
                .iter()
                .map(|file| file.display().to_string())
                .collect();
            println!("{}", serde_json::to_string(&files).map_err(Error::Encode)?);
            Ok(())
        }
        Mode::Check(kind) => check::print(kind, &options.root, options.entrypoints.as_deref()),
    }
}

fn main() -> ExitCode {
    let arguments: Vec<_> = std::env::args_os().skip(1).collect();
    if let Some(code) = vscode_build::command(&arguments) {
        return code;
    }
    if let Some(code) = plan::command(&arguments) {
        return code;
    }
    if let Some(code) = reports::parity::command(&arguments) {
        return code;
    }
    if let Some(code) = reports::support_table::command(&arguments) {
        return code;
    }
    if let Some(code) = vscode_scaffold::run(&arguments, support::framework::FOLDER_ENV) {
        return code;
    }
    let Err(error) = run() else {
        return ExitCode::SUCCESS;
    };
    eprintln!("{error}");
    ExitCode::FAILURE
}
