//! Finds installed packages as Node does, through the links of Bun's and pnpm's layouts.

use std::fs;
use std::path::{Path, PathBuf};

use serde::Deserialize;
use serde_json::{Map, Value};
use vscode_sources::{MANIFEST_FILE, NODE_MODULES};

use crate::error::{Error, Result};

/// What of a package's manifest says which others it needs and where it runs.
#[derive(Debug, Default, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub(super) struct Package {
    dependencies: Map<String, Value>,
    optional_dependencies: Map<String, Value>,
    peer_dependencies: Map<String, Value>,
    #[serde(rename = "os")]
    systems: Option<Vec<String>>,
    cpu: Option<Vec<String>>,
}

impl Package {
    /// The manifest of the package in `folder`.
    pub(super) fn read(folder: &Path) -> Result<Self> {
        let file = folder.join(MANIFEST_FILE);
        let text = fs::read(&file).map_err(Error::file("cannot read", &file))?;
        serde_json::from_slice(&text).map_err(|error| Error::invalid(&file, error.to_string()))
    }

    /// Whether it declares the platforms it runs on.
    pub(super) fn is_for_one_platform(&self) -> bool {
        self.systems.is_some() || self.cpu.is_some()
    }

    /// Every package it may load: peers, then dependencies, then optional ones, each once.
    pub(super) fn needed(&self) -> impl Iterator<Item = &str> {
        let peers = self.peer_dependencies.keys();
        let required = self
            .dependencies
            .keys()
            .filter(|name| !self.peer_dependencies.contains_key(*name));
        let optional = self.optional_dependencies.keys().filter(|name| {
            !self.peer_dependencies.contains_key(*name) && !self.dependencies.contains_key(*name)
        });
        peers.chain(required).chain(optional).map(String::as_str)
    }

    /// Whether the package fails without `name`.
    pub(super) fn requires(&self, name: &str) -> bool {
        self.dependencies.contains_key(name) && !self.optional_dependencies.contains_key(name)
    }
}

/// `folder/<name>`, where the name of a scoped package is two folders.
pub(super) fn within(folder: &Path, name: &str) -> PathBuf {
    name.split('/')
        .fold(folder.to_path_buf(), |path, part| path.join(part))
}

/// The real folder of the dependency `name` as the package in `from` resolves it; `None` when it
/// is not installed.
pub(super) fn find(name: &str, from: &Path) -> Option<PathBuf> {
    from.ancestors()
        .filter(|folder| folder.parent().is_some())
        .map(|folder| within(&folder.join(NODE_MODULES), name))
        .find(|candidate| candidate.join(MANIFEST_FILE).exists())
        .and_then(|candidate| hot_core::canonical(&candidate).ok())
}
