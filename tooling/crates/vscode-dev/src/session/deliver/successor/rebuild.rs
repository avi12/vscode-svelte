//! Has cargo write this program anew while it runs: the rename-aside, the turn and the stamp are
//! `handover`'s, shared with the other dev loops; what this program is built from is its own.

use std::path::{Path, PathBuf};

use xxhash_rust::xxh3::Xxh3;

use crate::support::error::{Error, Result};
use crate::support::framework::{self, BUILD_OUTPUT, TOOLING_FOLDER};
use crate::watching::contents::{files_under, hash};

const PACKAGE: &str = env!("CARGO_PKG_NAME");
/// Where a release build puts its programs, in the build folder.
const PROFILE_FOLDER: &str = "release";

/// The folder, from the workspace's, of the peer repository whose crates the workspace links by path.
const PEER_TOOLING: &str = "../../intellij-svelte/tooling";
const CRATES_FOLDER: &str = "crates";
/// The files of a workspace folder that decide what its crates build to.
const WORKSPACE_FILES: [&str; 2] = ["Cargo.toml", "Cargo.lock"];
/// What a crate's file must end with to decide what it builds to.
const INPUT_EXTENSIONS: [&str; 3] = ["rs", "toml", "lock"];

/// One hash of every file the crates of the workspace, and those it links by path from the peer
/// repository, are built from.
fn inputs_hash(workspace: &Path) -> u64 {
    let mut files = Vec::new();
    for tooling in [workspace.to_path_buf(), workspace.join(PEER_TOOLING)] {
        files.extend(WORKSPACE_FILES.map(|name| tooling.join(name)));
        let crates = files_under(&tooling.join(CRATES_FOLDER));
        files.extend(crates.into_iter().filter(|file| {
            let extension = file.extension().and_then(|found| found.to_str());
            extension.is_some_and(|found| INPUT_EXTENSIONS.contains(&found))
        }));
    }
    files.sort();
    let mut hasher = Xxh3::new();
    for file in files {
        hasher.update(file.to_string_lossy().as_bytes());
        // A manifest the workspace does not have reads as 0, like an unreadable file
        hasher.update(&hash(&file).unwrap_or(0).to_le_bytes());
    }
    hasher.digest()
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
    let is_built = handover::rebuild_if_changed(&program, inputs_hash(&workspace), || {
        framework::cargo_release_build(&workspace)
            .args(["--package", PACKAGE])
            .status()
            .is_ok_and(|found| found.success())
    })
    .map_err(Error::on("cannot rebuild", &program))?;
    Ok(is_built.then_some(program))
}
