//! The companions of an installed extension: small extensions without code that hold its
//! contributions, one per part, in its installed folder. VS Code adds and removes an extension
//! that never activated while it runs, so the loader swaps the parts that differ by editing the
//! list of installed extensions: no reload, and the extension itself is not touched.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::OnceLock;

use rayon::prelude::*;
use serde::Serialize;
use serde_json::{Map, Value};
use xxhash_rust::xxh3::Xxh3;

use crate::install::files::write_if_different;
use crate::install::manifest::translations::{self, Translations};
use crate::install::manifest::{Identity, Manifest};
use crate::support::contributions::{ContributionKind, ThemeContribution};
use crate::support::error::{Error, Result};
use crate::support::names::key;
use crate::tasks::answer::CompanionFiles;

mod assets;
mod includes;
mod links;
mod pinned;
mod proxy;
mod source;
mod split;
#[cfg(test)]
mod stability_tests;
#[cfg(test)]
mod tests;
mod uri;

pub(super) use pinned::carry;
use source::{follow_commands, slug, Companion, Source, NAME_MARK};
use split::{split, LEGACY_CONTAINER_PART};

/// What every companion's id of the extension `identity` begins with. The identity is the one the
/// companions are pinned to, not necessarily the extension's own now.
fn id_prefix(identity: &Identity) -> String {
    format!("{}.{}{NAME_MARK}", identity.publisher, identity.name)
}

/// The manifest's keys the running extension keeps as installed: what it is, what VS Code runs of it,
/// and the contributions, which the plan holds on their own.
const KEPT_KEYS: [&str; 6] = [
    key::NAME,
    key::PUBLISHER,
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
    /// What the ids of the companions an older version wrote begin with: they hold what the
    /// companions of now hold, so they are removed before those are added, once.
    legacy: Vec<String>,
    /// By view container it defines, the companion that holds a view there while the last one is
    /// swapped, which VS Code would close the container over.
    keepalives: BTreeMap<String, Companion>,
    /// The source manifest's contributions, which VS Code and the running code read as the
    /// extension's own.
    contributes: &'a Map<String, Value>,
    /// The other entries of the source manifest the running extension takes as they are now.
    manifest: Map<String, Value>,
    /// The messages the manifest's `%key%` texts name, by locale.
    translations: Translations,
    /// What the Extensions view shows of the extension, in one hash: the loader refreshes the view
    /// when it differs.
    presentation: String,
    extensions: Vec<Companion>,
    /// What the running code addresses a plugin behind the proxy by.
    #[serde(skip_serializing_if = "Option::is_none")]
    typescript_proxy: Option<proxy::Address>,
}

/// Brings the companions of the extension in `root`, installed in `folder`, up to date with the
/// contributions of its `manifest`, each in parallel, and writes the plan the loader follows;
/// returns whether the plan differs.
pub(crate) fn sync(
    folder: &Path,
    root: &Path,
    identity: &Identity,
    manifest: &Manifest,
    files: &CompanionFiles,
) -> Result<bool> {
    let empty = Map::new();
    let contributes = manifest
        .get(key::CONTRIBUTES)
        .and_then(Value::as_object)
        .unwrap_or(&empty);
    let hot = folder.join(&files.folder);
    // Named by the first identity installed, so a rename touches no companion
    let pinned = pinned::resolve(&hot, identity)?;
    let source = Source {
        root,
        hot,
        identity: &pinned,
        current: identity,
        manifest,
        translations: OnceLock::new(),
        messages: translations::read(root),
        commands: &files.id_commands,
    };
    includes::touch_changed(root, &source.hot, contributes)?;
    let (held, plugins) = proxy::take(&source.hot, contributes);
    let mut drafts = split(&held)
        .into_par_iter()
        .map(|part| source.draft(part))
        .collect::<Result<Vec<_>>>()?;
    follow_commands(&mut drafts);
    let links = source.links(&drafts);
    let mut extensions = drafts
        .into_par_iter()
        .map(|draft| source.write_draft(draft, &links))
        .collect::<Result<Vec<_>>>()?;
    let mut typescript_proxy = None;
    if let Some(plugins) = plugins {
        let (companion, address) = proxy::write(&source, &plugins, files)?;
        extensions.push(companion);
        typescript_proxy = Some(address);
    }
    let colors = ContributionKind::Colors.key();
    if contributes.contains_key(colors) {
        let own = format!("{}{NAME_MARK}{colors}-", pinned.name);
        let found = extensions
            .iter()
            .find(|companion| companion.id.contains(&own))
            .cloned();
        if let Some(found) = found {
            extensions.push(source.restyle(&found)?);
        }
    }
    let mut keepalives = BTreeMap::new();
    for container in extensions.iter().flat_map(Companion::containers) {
        keepalives.insert(container.clone(), source.keepalive(container)?);
    }
    let prefix = id_prefix(&pinned);
    let overlapping = ThemeContribution::ALL
        .into_iter()
        .map(|theme| format!("{prefix}{}-", slug(theme.key())))
        .collect();
    let plan = Plan {
        legacy: vec![format!("{prefix}{LEGACY_CONTAINER_PART}")],
        keepalives,
        prefix,
        overlapping,
        contributes,
        manifest: manifest
            .iter()
            .filter(|(name, _)| !KEPT_KEYS.contains(&name.as_str()))
            .map(|(key, value)| (key.clone(), value.clone()))
            .collect(),
        presentation: presentation(root, manifest, &source.messages),
        translations: source.messages.clone(),
        extensions,
        typescript_proxy,
    };
    let mut text = serde_json::to_string_pretty(&plan).map_err(Error::Encode)?;
    text.push('\n');
    write_if_different(&source.hot.join(&files.plan), text.as_bytes())
}

/// The manifest's keys the Extensions view shows.
const SHOWN_KEYS: [&str; 5] = [
    key::DISPLAY_NAME,
    "description",
    "categories",
    "galleryBanner",
    key::ICON,
];

fn presentation(root: &Path, manifest: &Manifest, messages: &Translations) -> String {
    let mut hasher = Xxh3::new();
    for name in SHOWN_KEYS {
        let value = manifest.get(name);
        hasher.update(value.map_or_else(String::new, Value::to_string).as_bytes());
        let text = value.and_then(Value::as_str);
        if let Some(message) = text.and_then(|found| translations::resolve(messages, found)) {
            hasher.update(message.as_bytes());
        }
    }
    let icon = manifest.get(key::ICON).and_then(Value::as_str);
    if let Some(bytes) = icon.and_then(|found| fs::read(root.join(found)).ok()) {
        hasher.update(&bytes);
    }
    format!("{:016x}", hasher.digest())
}

/// The companions' folders in `hot` that hold `file`, which a new version of it reaches too.
pub(crate) fn holders(hot: &Path, file: &str) -> Vec<PathBuf> {
    fs::read_dir(hot)
        .into_iter()
        .flatten()
        .flatten()
        .map(|entry| entry.path().join(file))
        // A bundle brings files beside the one the manifest names, which the folder holds too
        .filter(|target| target.parent().is_some_and(Path::is_dir))
        .collect()
}
