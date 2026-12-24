//! The commands that write a report of the repository from data, or check the committed one.

use std::fmt::Display;
use std::process::ExitCode;

pub(crate) mod parity;
pub(crate) mod support_table;

/// Asks for a check, which writes nothing and fails when the report is out of date.
const CHECK_FLAG: &str = "--check";

/// The exit code of a command, whose error is printed.
fn finish<Error: Display>(result: Result<(), Error>) -> ExitCode {
    let Err(error) = result else {
        return ExitCode::SUCCESS;
    };
    eprintln!("{error}");
    ExitCode::FAILURE
}
