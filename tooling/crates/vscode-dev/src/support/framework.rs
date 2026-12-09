//! Where vscode-svelte's own sources are, and how its programs are started.

use std::ffi::OsStr;
use std::path::{Path, PathBuf};
use std::process::Command;

/// The environment variable that names the Node the tasks run on, which the command line sets.
pub(crate) const NODE_ENV: &str = "VSCODE_SVELTE_NODE";
const DEFAULT_NODE: &str = "node";
/// The Cargo workspace of vscode-svelte, from its folder.
pub(crate) const TOOLING_FOLDER: &str = "tooling";
/// The folder cargo builds into, in a workspace.
pub(crate) const BUILD_OUTPUT: &str = "target";
/// vscode-svelte's command line, from its folder.
pub(crate) const CLI_SCRIPT: &str = "src/cli.ts";
/// The environment variable that names vscode-svelte's folder, which the command line sets: a
/// published binary was built from a folder this machine lacks.
pub(crate) const FOLDER_ENV: &str = "VSCODE_SVELTE_FOLDER";
pub(crate) const CANNOT_START_NODE: &str = "cannot start node";
/// This crate's folder, from vscode-svelte's.
const OWN_CRATE: &str = "tooling/crates/vscode-dev";

/// vscode-svelte's folder: the one the command line names, else the one this crate was built from.
pub(crate) fn folder() -> PathBuf {
    if let Some(named) = std::env::var_os(FOLDER_ENV) {
        return PathBuf::from(named);
    }
    let own = Path::new(env!("CARGO_MANIFEST_DIR"));
    own.ancestors()
        .nth(Path::new(OWN_CRATE).components().count())
        .unwrap_or(own)
        .to_path_buf()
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

/// A release build in the Cargo workspace `workspace`, to which the packages are added.
pub(crate) fn cargo_release_build(workspace: &Path) -> Command {
    let mut command = background("cargo");
    command
        .args(["build", "--release", "--target-dir"])
        .arg(workspace.join(BUILD_OUTPUT))
        .current_dir(workspace);
    command
}
