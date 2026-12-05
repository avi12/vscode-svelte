//! `vscode-matrix-runner <program> [arguments]`: runs it on a private Windows desktop, where no
//! window of it, or of anything it starts, shows or takes the focus, and in a job that ends them
//! all with this process.

use std::process::ExitCode;

#[cfg(windows)]
fn main() -> ExitCode {
    let arguments: Vec<_> = std::env::args_os().skip(1).collect();
    if arguments.is_empty() {
        eprintln!("Usage: vscode-matrix-runner <program> [arguments]");
        return ExitCode::FAILURE;
    }
    match private_desktop::run_on_private_desktop(&arguments) {
        Ok(code) => u8::try_from(code).map_or(ExitCode::FAILURE, ExitCode::from),
        Err(error) => {
            eprintln!("cannot run on a private desktop: {error}");
            ExitCode::FAILURE
        }
    }
}

#[cfg(not(windows))]
fn main() -> ExitCode {
    eprintln!("vscode-matrix-runner needs Windows: it hides the windows on a desktop of their own");
    ExitCode::FAILURE
}
