//! `vscode-dev support [--check]` writes `docs/guide/language-support-table.md`, or fails when it is
//! out of date or a feature is not classified; `vscode-dev support snapshot <finished-proposals.md>
//! <day>` takes a new list of TC39's finished proposals. `vscode-support` holds the rules.

use std::ffi::OsString;
use std::path::Path;
use std::process::ExitCode;

use vscode_support::{Mode, Result};

use crate::reports::{finish, CHECK_FLAG};

const COMMAND: &str = "support";
const SNAPSHOT: &str = "snapshot";

/// What the command line asks for.
enum Request<'a> {
    Table(Mode),
    Snapshot { list: &'a OsString, day: &'a str },
}

fn request(rest: &[OsString]) -> Option<Request<'_>> {
    match rest {
        [] => Some(Request::Table(Mode::Write)),
        [flag] if flag == CHECK_FLAG => Some(Request::Table(Mode::Check)),
        [word, list, day] if word == SNAPSHOT => Some(Request::Snapshot {
            list,
            day: day.to_str()?,
        }),
        _ => None,
    }
}

fn execute(request: &Request<'_>) -> Result<()> {
    let root = Path::new(".");
    match request {
        Request::Table(mode) => vscode_support::run(root, *mode),
        Request::Snapshot { list, day } => {
            vscode_support::snapshot_proposals(root, Path::new(list), day)
        }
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
        eprintln!("usage: vscode-dev support [--check | snapshot <finished-proposals.md> <day>]");
        return Some(ExitCode::FAILURE);
    };
    Some(finish(execute(&asked)))
}

#[cfg(test)]
mod tests {
    use std::ffi::OsString;

    use crate::reports::support_table::{request, Request};
    use vscode_support::Mode;

    fn words(list: &[&str]) -> Vec<OsString> {
        list.iter().map(OsString::from).collect()
    }

    #[test]
    fn writes_checks_or_takes_a_snapshot_and_refuses_the_rest() {
        assert!(matches!(
            request(&words(&[])),
            Some(Request::Table(Mode::Write))
        ));
        assert!(matches!(
            request(&words(&["--check"])),
            Some(Request::Table(Mode::Check))
        ));
        assert!(matches!(
            request(&words(&["snapshot", "list.md", "2026-12-23"])),
            Some(Request::Snapshot {
                day: "2026-12-23",
                ..
            })
        ));
        assert!(request(&words(&["snapshot", "list.md"])).is_none());
        assert!(request(&words(&["--other"])).is_none());
    }
}
