//! The handshake with the loader: it passes the version of the protocol it speaks, and a server
//! built for another refuses to serve, rather than fail on a message later.

use std::ffi::OsString;

const FLAG: &str = "--protocol";
/// Read by the build script from the loader's `protocol.cjs`, its one home.
const VERSION: &str = env!("VSCODE_HOT_PROTOCOL");

/// Takes the loader's flag out of `arguments`.
pub(crate) fn take(arguments: &mut Vec<OsString>) -> Result<(), String> {
    let spoken = arguments
        .iter()
        .position(|found| found == FLAG)
        .filter(|position| position + 1 < arguments.len())
        .map(|position| arguments.drain(position..position + 2).nth(1));
    let spoken = spoken.flatten();
    let is_same = spoken.as_deref().is_some_and(|found| found == VERSION);
    if is_same {
        return Ok(());
    }
    let theirs = spoken.map_or_else(
        || "none".to_owned(),
        |found| found.to_string_lossy().into_owned(),
    );
    Err(format!(
        "vscode-hot speaks protocol {VERSION} and the loader {theirs}: build or install the \
         one that matches (`cargo build --release` in vscode-svelte's `tooling`)"
    ))
}

#[cfg(test)]
mod tests {
    use std::ffi::OsString;

    use crate::protocol::{take, VERSION};

    #[test]
    fn serves_only_the_version_it_was_built_with() {
        let arguments = |values: &[&str]| values.iter().map(OsString::from).collect::<Vec<_>>();
        let mut matching = arguments(&["--protocol", VERSION, "--root", "x"]);
        assert_eq!(take(&mut matching), Ok(()));
        assert_eq!(matching, arguments(&["--root", "x"]));
        for other in [&["--protocol", "0"][..], &["--root", "x"], &["--protocol"]] {
            assert!(take(&mut arguments(other)).is_err());
        }
    }
}
