//! The companions of an installed extension: small extensions without code that hold its
//! contributions, one per part, in its installed folder. VS Code adds and removes an extension
//! that never activated while it runs, so the loader swaps the parts that differ by editing the
//! list of installed extensions: no reload, and the extension itself is not touched.

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use rayon::prelude::*;
use serde::Serialize;
use serde_json::{Map, Value};

use crate::install::files::write_if_different;
use crate::install::manifest::{Identity, Manifest};
use crate::support::contributions::{ContributionKind, ThemeContribution};
use crate::support::error::{Error, Result};
use crate::support::names::key;

mod assets;
mod includes;
mod source;
mod split;
#[cfg(test)]
mod tests;
mod uri;

use source::{slug, Companion, Source, NAME_MARK};
use split::split;

/// The folder, in the installed extension, that holds the companions and their plan.
pub(super) const HOT_FOLDER: &str = "vscode-svelte-hot";
/// The list the loader follows.
const PLAN_FILE: &str = "plan.json";
/// The manifest's keys the running extension keeps as installed: what it is, what VS Code runs of it,
/// and the contributions, which the plan holds on their own.
const KEPT_KEYS: [&str; 7] = [
    key::NAME,
    key::PUBLISHER,
    key::VERSION,
    key::MAIN,
    key::ACTIVATION_EVENTS,
    key::CONTRIBUTES,
    key::METADATA,
];
/// What the installed extension's companions should be.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Plan<'a> {
    /// What every companion's id begins with, so the loader knows its own in the list.
    prefix: String,
    /// What the ids of theme companions begin with. VS Code drops the user's choice of a theme that
    /// is contributed by none for a moment, so a new one is added before the old one is removed.
    overlapping: Vec<String>,
    /// The source manifest's contributions, which VS Code and the running code read as the
    /// extension's own.
    contributes: &'a Map<String, Value>,
    /// The other entries of the source manifest the running extension takes as they are now.
    manifest: Map<String, Value>,
    extensions: Vec<Companion>,
}

/// Brings the companions of the extension in `root`, installed in `folder`, up to date with the
/// contributions of its `manifest`, each in parallel, and writes the plan the loader follows;
/// returns whether the plan differs.
pub(crate) fn sync(
    folder: &Path,
    root: &Path,
    identity: &Identity,
    manifest: &Manifest,
) -> Result<bool> {
    let empty = Map::new();
    let contributes = manifest
        .get(key::CONTRIBUTES)
        .and_then(Value::as_object)
        .unwrap_or(&empty);
    let source = Source {
        root,
        hot: folder.join(HOT_FOLDER),
        identity,
        manifest,
        translations: OnceLock::new(),
    };
    includes::touch_changed(root, &source.hot, contributes)?;
    let mut extensions = split(contributes)
        .into_par_iter()
        .map(|part| source.write(part))
        .collect::<Result<Vec<_>>>()?;
    let colors = ContributionKind::Colors.key();
    if contributes.contains_key(colors) {
        let own = format!("{}{NAME_MARK}{colors}-", identity.name);
        let found = extensions
            .iter()
            .find(|companion| companion.id.contains(&own))
            .cloned();
        if let Some(found) = found {
            extensions.push(source.restyle(&found)?);
        }
    }
    let prefix = format!("{}.{}{NAME_MARK}", identity.publisher, identity.name);
    let overlapping = ThemeContribution::ALL
        .into_iter()
        .map(|theme| format!("{prefix}{}-", slug(theme.key())))
        .collect();
    let plan = Plan {
        prefix,
        overlapping,
        contributes,
        manifest: manifest
            .iter()
            .filter(|(name, _)| !KEPT_KEYS.contains(&name.as_str()))
            .map(|(key, value)| (key.clone(), value.clone()))
            .collect(),
        extensions,
    };
    let mut text = serde_json::to_string_pretty(&plan).map_err(Error::Encode)?;
    text.push('\n');
    write_if_different(&source.hot.join(PLAN_FILE), text.as_bytes())
}

/// The companions' folders in `folder` that hold `file`, which a new version of it reaches too.
pub(crate) fn holders(folder: &Path, file: &str) -> Vec<PathBuf> {
    fs::read_dir(folder.join(HOT_FOLDER))
        .into_iter()
        .flatten()
        .flatten()
        .map(|entry| entry.path().join(file))
        // A bundle brings files beside the one the manifest names, which the folder holds too
        .filter(|target| target.parent().is_some_and(Path::is_dir))
        .collect()
}
