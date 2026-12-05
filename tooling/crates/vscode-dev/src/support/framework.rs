//! Where vscode-svelte's own sources are, and how its programs are started.

use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::process::Command;

/// The environment variable that names the Node the tasks run on, which the command line sets.
const NODE_ENV: &str = "VSCODE_SVELTE_NODE";
const DEFAULT_NODE: &str = "node";
/// This crate's folder, from vscode-svelte's.
const OWN_CRATE: &str = "tooling/crates/vscode-dev";

/// vscode-svelte's folder: this crate was built from it.
pub(crate) fn folder() -> PathBuf {
    let own = Path::new(env!("CARGO_MANIFEST_DIR"));
    own.ancestors()
        .nth(Path::new(OWN_CRATE).components().count())
        .unwrap_or(own)
        .to_path_buf()
}

/// The folder of this program's own sources, whose edit only a new `dev` runs.
pub(crate) fn own_sources() -> PathBuf {
    folder().join(OWN_CRATE)
}

/// A command that yields the processor to the developer's editor, as does every process it starts.
#[cfg(windows)]
pub(crate) fn background(program: impl AsRef<OsStr>) -> Command {
    use std::os::windows::process::CommandExt;

    const BELOW_NORMAL_PRIORITY_CLASS: u32 = 0x0000_4000;
    let mut command = Command::new(program);
    command.creation_flags(BELOW_NORMAL_PRIORITY_CLASS);
    command
}

/// A command that yields the processor to the developer's editor, as does every process it starts.
#[cfg(not(windows))]
pub(crate) fn background(program: impl AsRef<OsStr>) -> Command {
    const BELOW_NORMAL_NICENESS: &str = "10";
    let mut command = Command::new("nice");
    command.args(["-n", BELOW_NORMAL_NICENESS]).arg(program);
    command
}

/// Node, at below normal priority.
pub(crate) fn node() -> Command {
    background(std::env::var_os(NODE_ENV).unwrap_or_else(|| DEFAULT_NODE.into()))
}
