//! An edit of this program's own sources: it builds itself anew while the running one keeps the
//! loop, then hands the extension over to the new build. VS Code and its open pages take no part.

use std::ffi::OsString;
use std::fs;
use std::path::{Path, PathBuf};

use crate::support::error::{Error, Result};
use crate::support::framework;

const PACKAGE: &str = "vscode-dev";
const WORKSPACE: &str = "tooling";
const TARGET: &str = "target";
/// What a running program is renamed to, so the build can write its name again.
const REPLACED_EXTENSION: &str = "replaced";

/// The names the running program has in the build folder: Windows locks what runs, but lets it be
/// renamed, and the linker writes both.
fn names(running: &Path) -> Vec<PathBuf> {
    let Some((folder, extension)) = running.parent().zip(running.extension()) else {
        return vec![running.to_path_buf()];
    };
    let linked = folder
        .join("deps")
        .join(PACKAGE.replace('-', "_"))
        .with_extension(extension);
    [running.to_path_buf(), linked]
        .into_iter()
        .filter(|name| name.is_file())
        .collect()
}

/// Removes what earlier builds renamed, where nothing runs it anymore.
fn clear_replaced(running: &Path) {
    let folders = running
        .parent()
        .into_iter()
        .flat_map(|folder| [folder.to_path_buf(), folder.join("deps")]);
    for entry in folders.flat_map(fs::read_dir).flatten().flatten() {
        let file = entry.path();
        let is_replaced = file
            .extension()
            .and_then(|extension| extension.to_str())
            .is_some_and(|extension| extension.ends_with(REPLACED_EXTENSION));
        if is_replaced {
            // One still running stays until a later build
            drop(fs::remove_file(file));
        }
    }
}

/// Builds this program from its sources; returns it, or `None` when the build failed, which leaves
/// everything as it was.
pub(super) fn build() -> Result<Option<PathBuf>> {
    let running = std::env::current_exe().map_err(Error::context("cannot find this program"))?;
    clear_replaced(&running);
    let mut renamed = Vec::new();
    if cfg!(windows) {
        for name in names(&running) {
            let aside = name.with_extension(format!("{}-{REPLACED_EXTENSION}", std::process::id()));
            fs::rename(&name, &aside).map_err(Error::on("cannot rename", &name))?;
            renamed.push((name, aside));
        }
    }
    let workspace = framework::folder().join(WORKSPACE);
    let status = framework::background("cargo")
        .args(["build", "--release", "--package", PACKAGE, "--target-dir"])
        .arg(workspace.join(TARGET))
        .current_dir(&workspace)
        .status();
    let is_built = status.is_ok_and(|found| found.success()) && running.is_file();
    if is_built {
        return Ok(Some(running));
    }
    for (name, aside) in renamed {
        if !name.exists() {
            fs::rename(&aside, &name).map_err(Error::on("cannot restore", &name))?;
        }
    }
    Ok(None)
}

/// Runs `program` with the arguments this one was given, on this terminal, until it ends.
pub(super) fn run(program: &Path) -> Result<()> {
    let arguments: Vec<OsString> = std::env::args_os().skip(1).collect();
    let status = framework::background(program)
        .args(arguments)
        .status()
        .map_err(Error::context("cannot start the new vscode-dev"))?;
    status
        .success()
        .then_some(())
        .ok_or(Error::Failed("vscode-dev"))
}
