//! What vscode-svelte's crates each need, from its one definition.

use std::path::{Component, Path, PathBuf};

use serde::Deserialize;

/// A package's manifest, an extension's included.
pub const MANIFEST_FILE: &str = "package.json";
/// The folder dependencies are installed in.
pub const NODE_MODULES: &str = "node_modules";

/// The flag of the servers' command lines that names the extension folder.
pub const ROOT_FLAG: &str = "--root";
/// The flag that asks for a web extension host.
pub const WEB_FLAG: &str = "--web";

/// `path` with every `.` and `..` resolved by its text alone, as Node's `path.resolve` does.
pub fn normalize(path: &Path) -> PathBuf {
    let mut normalized = PathBuf::new();
    for part in path.components() {
        match part {
            Component::CurDir => {}
            Component::ParentDir => {
                normalized.pop();
            }
            other => normalized.push(other),
        }
    }
    normalized
}

/// A setting written as one value or a list of them.
#[derive(Debug, Deserialize)]
#[serde(untagged)]
pub enum OneOrMany<Item> {
    /// A list.
    Many(Vec<Item>),
    /// One value alone.
    One(Item),
}

impl<Item> Default for OneOrMany<Item> {
    fn default() -> Self {
        Self::Many(Vec::new())
    }
}

impl<Item> OneOrMany<Item> {
    /// The values, however many were written.
    pub fn as_slice(&self) -> &[Item] {
        match self {
            Self::Many(items) => items,
            Self::One(item) => std::slice::from_ref(item),
        }
    }
}
