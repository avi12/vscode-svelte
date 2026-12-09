//! The folders outside an extension whose edits are the extension's too: those its `paths` lead
//! to, and the sibling packages of its workspace. Both dev servers watch them.

use std::ffi::OsString;
use std::path::{Path, PathBuf};

mod arguments;
pub mod debounce;
pub mod globs;
mod jsonc;
mod shared;
mod tsconfig;
mod workspace;

pub use arguments::{value_of, watching_sources};
pub use jsonc::read as read_jsonc;
pub use shared::{normalize, OneOrMany, MANIFEST_FILE, NODE_MODULES, ROOT_FLAG, WEB_FLAG};
pub use tsconfig::{chain, Chain};
pub use workspace::workspace_folders;

/// Whether some part of `path` is a `node_modules` folder.
fn is_installed(path: &Path) -> bool {
    path.components()
        .any(|part| part.as_os_str() == NODE_MODULES)
}

/// `NODE_MODULES/name` of `folder` and of each folder above it, nearest first.
fn candidates<'a>(folder: &'a Path, name: &'a str) -> impl Iterator<Item = PathBuf> + 'a {
    folder
        .ancestors()
        .map(move |above| above.join(NODE_MODULES).join(name))
}

/// Every folder the servers watch besides the extension folder `root`; the sources of `covered`
/// folders are watched already.
pub fn outside_sources(root: &Path, covered: &[PathBuf]) -> Vec<PathBuf> {
    // Compared with real paths, so it is one too
    let root = &hot_core::canonical(root).unwrap_or_else(|_| root.to_path_buf());
    let (mut folders, aliased) = rayon::join(
        || workspace_folders(root, covered),
        || chain(root).outside_folders,
    );
    folders.extend(aliased);
    folders.sort();
    folders.dedup();
    folders
}

/// An argument as the servers' command lines take it.
fn argument(value: impl Into<OsString>) -> OsString {
    value.into()
}
