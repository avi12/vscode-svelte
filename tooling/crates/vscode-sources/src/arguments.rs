//! The servers' command lines.

use std::ffi::{OsStr, OsString};
use std::path::PathBuf;

use crate::{argument, outside_sources};

const ROOT: &str = "--root";
const WATCH: &str = "--watch";

/// The value that follows `flag`.
pub fn value_of<'a>(arguments: &'a [OsString], flag: &str) -> Option<&'a OsStr> {
    let mut rest = arguments.iter().skip_while(|found| *found != flag);
    rest.next()?;
    rest.next().map(OsString::as_os_str)
}

/// `arguments` with a `--watch` for each source folder outside the one `--root` names, other than
/// below the folder the flag `covered` names, if any.
pub fn watching_sources(mut arguments: Vec<OsString>, covered: Option<&str>) -> Vec<OsString> {
    let Some(root) = value_of(&arguments, ROOT).map(PathBuf::from) else {
        return arguments;
    };
    let covered: Vec<PathBuf> = covered
        .and_then(|flag| value_of(&arguments, flag))
        .map(PathBuf::from)
        .into_iter()
        .collect();
    let watched = outside_sources(&root, &covered);
    arguments.extend(
        watched
            .into_iter()
            .flat_map(|folder| [argument(WATCH), argument(folder)]),
    );
    arguments
}
