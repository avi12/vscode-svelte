//! The vscode-svelte the extension has installed. Upgrading it brings another `dev`, which this
//! running one hands over to.

use std::fs;
use std::path::{Path, PathBuf};

use serde::Deserialize;
use vscode_sources::{MANIFEST_FILE, NODE_MODULES};

const PACKAGE_NAME: &str = "vscode-svelte";

#[derive(Deserialize)]
struct Manifest {
    version: String,
}

/// One installed copy.
#[derive(Debug, Clone)]
pub(crate) struct Package {
    /// Where the extension's imports find it.
    pub(crate) folder: PathBuf,
    /// The folder that links to, which a store names by version.
    real: PathBuf,
    version: String,
}

impl PartialEq for Package {
    fn eq(&self, other: &Self) -> bool {
        (&self.real, &self.version) == (&other.real, &other.version)
    }
}

/// The nearest copy installed at or above the extension folder `root`, as Node resolves it; `None`
/// without one, as while a package manager replaces it.
pub(crate) fn installed(root: &Path) -> Option<Package> {
    let folder = root
        .ancestors()
        .map(|above| above.join(NODE_MODULES).join(PACKAGE_NAME))
        .find(|folder| folder.join(MANIFEST_FILE).is_file())?;
    let manifest = fs::read(folder.join(MANIFEST_FILE)).ok()?;
    let Manifest { version } = serde_json::from_slice(&manifest).ok()?;
    let real = fs::canonicalize(&folder).ok()?;
    Some(Package {
        folder,
        real,
        version,
    })
}
