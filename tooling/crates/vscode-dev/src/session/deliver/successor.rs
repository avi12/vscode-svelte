//! An edit of this program's own sources: it builds itself anew while the running one keeps the
//! loop, then hands the extension over to the new build. VS Code and its open pages take no part.

use std::ffi::OsString;
use std::fs;
use std::path::{Path, PathBuf};

use crate::support::error::{Error, Result};
use crate::support::framework::{self, BUILD_OUTPUT, TOOLING_FOLDER};

const PACKAGE: &str = env!("CARGO_PKG_NAME");
/// Where a release build puts its programs, in the build folder.
const PROFILE_FOLDER: &str = "release";
/// Where cargo links a program before it copies it beside.
const LINK_FOLDER: &str = "deps";
/// What a running program is renamed to, so the build can write its name again.
const REPLACED_EXTENSION: &str = "replaced";

/// The names a program has in the build folder: Windows locks what runs, but lets it be renamed,
/// and the linker writes both.
fn names(program: &Path) -> Vec<PathBuf> {
    let Some((folder, extension)) = program.parent().zip(program.extension()) else {
        return vec![program.to_path_buf()];
    };
    let linked = folder
        .join(LINK_FOLDER)
        .join(PACKAGE.replace('-', "_"))
        .with_extension(extension);
    [program.to_path_buf(), linked]
        .into_iter()
        .filter(|name| name.is_file())
        .collect()
}

/// Removes what earlier builds renamed, where nothing runs it anymore.
fn clear_replaced(program: &Path) {
    let folders = program
        .parent()
        .into_iter()
        .flat_map(|folder| [folder.to_path_buf(), folder.join(LINK_FOLDER)]);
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

/// Has `cargo` write `program` anew, renaming first what a running one would lock; a failed build
/// gets the old names back.
fn rebuild(program: PathBuf, cargo: impl FnOnce() -> bool) -> Result<Option<PathBuf>> {
    clear_replaced(&program);
    let mut renamed = Vec::new();
    if cfg!(windows) {
        for name in names(&program) {
            let aside = name.with_extension(format!("{}-{REPLACED_EXTENSION}", std::process::id()));
            fs::rename(&name, &aside).map_err(Error::on("cannot rename", &name))?;
            renamed.push((name, aside));
        }
    }
    if cargo() && program.is_file() {
        return Ok(Some(program));
    }
    for (name, aside) in renamed {
        if !name.exists() {
            fs::rename(&aside, &name).map_err(Error::on("cannot restore", &name))?;
        }
    }
    Ok(None)
}

/// Builds this program from its sources; returns it, or `None` when the build failed, which leaves
/// everything as it was. The one running may be a copy elsewhere, so the build's own output is
/// what counts.
pub(in crate::session) fn build() -> Result<Option<PathBuf>> {
    let workspace = framework::folder().join(TOOLING_FOLDER);
    let program = workspace
        .join(BUILD_OUTPUT)
        .join(PROFILE_FOLDER)
        .join(format!("{PACKAGE}{}", std::env::consts::EXE_SUFFIX));
    rebuild(program, || {
        framework::cargo_release_build(&workspace)
            .args(["--package", PACKAGE])
            .status()
            .is_ok_and(|found| found.success())
    })
}

/// Runs `program` with the arguments this one was given, on this terminal, until it ends.
pub(in crate::session) fn run(program: &Path) -> Result<()> {
    let arguments: Vec<OsString> = std::env::args_os().skip(1).collect();
    let status = framework::background(program)
        .args(arguments)
        .status()
        .map_err(Error::context("cannot start the new vscode-dev"))?;
    status.success().then_some(()).ok_or(Error::Failed(PACKAGE))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn program(case: &str) -> PathBuf {
        let folder = std::env::temp_dir().join(format!("successor-{case}-{}", std::process::id()));
        fs::create_dir_all(&folder).unwrap();
        folder.join(format!("{PACKAGE}{}", std::env::consts::EXE_SUFFIX))
    }

    #[test]
    fn takes_what_cargo_wrote_though_this_program_runs_elsewhere() {
        let program = program("built");
        let built = rebuild(program.clone(), || fs::write(&program, "next").is_ok()).unwrap();
        assert_eq!(built, Some(program.clone()));
        fs::remove_dir_all(program.parent().unwrap()).unwrap();
    }

    #[test]
    fn keeps_the_old_program_when_the_build_fails() {
        let program = program("failed");
        fs::write(&program, "old").unwrap();
        assert_eq!(rebuild(program.clone(), || false).unwrap(), None);
        assert_eq!(fs::read_to_string(&program).unwrap(), "old");
        fs::remove_dir_all(program.parent().unwrap()).unwrap();
    }
}
