//! `vscode-dev parity [--check]` writes `PARITY.md`, or fails when it is out of date or the
//! mapping is wrong; `vscode-dev parity snapshot <@types/chrome folder>` takes a new snapshot of
//! the `chrome.*` namespaces. `vscode-parity` holds the rules; what only TypeScript's checker can
//! answer, which names the package exports, runs in a Node process that ends with its answer.

use std::ffi::OsString;
use std::io::Write;
use std::path::Path;
use std::process::{ExitCode, Stdio};

use vscode_parity::{Error, Mode, Result};

use crate::support::framework;

const COMMAND: &str = "parity";
const CHECK_FLAG: &str = "--check";
const SNAPSHOT: &str = "snapshot";
const EXPORTS_SCRIPT: &str = "scripts/parity/exports.ts";

/// What the command line asks for.
enum Request<'a> {
    Report(Mode),
    Snapshot(&'a OsString),
}

fn request(rest: &[OsString]) -> Option<Request<'_>> {
    match rest {
        [] => Some(Request::Report(Mode::Write)),
        [flag] if flag == CHECK_FLAG => Some(Request::Report(Mode::Check)),
        [word, folder] if word == SNAPSHOT => Some(Request::Snapshot(folder)),
        _ => None,
    }
}

fn exports(claims: &[String]) -> Result<Vec<String>> {
    let fail = |reason: &str| Error::Exports(reason.to_owned());
    let mut child = framework::node()
        .arg(framework::folder().join(EXPORTS_SCRIPT))
        .current_dir(framework::folder())
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()
        .map_err(|source| Error::Exports(format!("{}: {source}", framework::CANNOT_START_NODE)))?;
    let input = serde_json::to_vec(claims).map_err(|source| Error::Exports(source.to_string()))?;
    child
        .stdin
        .take()
        .ok_or_else(|| fail("no standard input"))?
        .write_all(&input)
        .map_err(|source| Error::Exports(source.to_string()))?;
    let output = child
        .wait_with_output()
        .map_err(|source| Error::Exports(source.to_string()))?;
    if !output.status.success() {
        return Err(fail("the task failed"));
    }
    serde_json::from_slice(&output.stdout).map_err(|source| Error::Exports(source.to_string()))
}

fn execute(request: &Request<'_>) -> Result<()> {
    let root = Path::new(".");
    match request {
        Request::Report(mode) => vscode_parity::run(root, *mode, exports),
        Request::Snapshot(folder) => vscode_parity::snapshot_chrome(root, Path::new(folder)),
    }
}

/// Runs the command the `arguments` name; `None` when they are another command's.
pub(crate) fn command(arguments: &[OsString]) -> Option<ExitCode> {
    let (first, rest) = arguments.split_first()?;
    let is_other_command = first != COMMAND;
    if is_other_command {
        return None;
    }
    let Some(asked) = request(rest) else {
        eprintln!("usage: vscode-dev parity [--check | snapshot <@types/chrome folder>]");
        return Some(ExitCode::FAILURE);
    };
    Some(match execute(&asked) {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("{error}");
            ExitCode::FAILURE
        }
    })
}

#[cfg(test)]
mod tests {
    use std::ffi::OsString;

    use crate::parity::{request, Request};
    use vscode_parity::Mode;

    fn words(list: &[&str]) -> Vec<OsString> {
        list.iter().map(OsString::from).collect()
    }

    #[test]
    fn writes_checks_or_takes_a_snapshot_and_refuses_the_rest() {
        assert!(matches!(
            request(&words(&[])),
            Some(Request::Report(Mode::Write))
        ));
        assert!(matches!(
            request(&words(&["--check"])),
            Some(Request::Report(Mode::Check))
        ));
        assert!(matches!(
            request(&words(&["snapshot", "x"])),
            Some(Request::Snapshot(_))
        ));
        assert!(request(&words(&["snapshot"])).is_none());
        assert!(request(&words(&["--other"])).is_none());
    }
}
