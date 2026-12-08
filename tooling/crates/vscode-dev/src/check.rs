//! What is wrong with an extension, which `build`, its tests and the dev loop each ask for:
//! `vscode-dev check <manifest|i18n|entries> [--entrypoints <folder>]` prints it as JSON.

use std::path::Path;

use crate::support::entries;
use crate::support::error::{Error, Result};

pub(crate) mod i18n;
pub(crate) mod imports;
pub(crate) mod manifest;

/// What to check.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Kind {
    Manifest,
    I18n,
    /// The entrypoints beside the host modules and pages.
    Entries,
}

impl Kind {
    /// The kind the command line names.
    pub(crate) fn named(name: &str) -> Option<Self> {
        match name {
            "manifest" => Some(Self::Manifest),
            "i18n" => Some(Self::I18n),
            "entries" => Some(Self::Entries),
            _ => None,
        }
    }
}

/// Prints what the check of the extension in `root` finds.
pub(crate) fn print(kind: Kind, root: &Path, entrypoints: Option<&Path>) -> Result<()> {
    let found = match kind {
        Kind::Manifest => serde_json::to_string(&manifest::all_problems(root, entrypoints)?),
        Kind::I18n => serde_json::to_string(&i18n::report(root)?),
        Kind::Entries => {
            serde_json::to_string(&entries::discover(entrypoints.ok_or(Error::Usage)?))
        }
    }
    .map_err(Error::Encode)?;
    println!("{found}");
    Ok(())
}
