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
use serde_json::{json, Map, Value};
use xxhash_rust::xxh3::Xxh3;

use crate::install::files::{copy_if_different, write_if_different};
use crate::install::manifest::{Identity, Manifest};
use crate::install::paths::uri_relative;
use crate::support::contributions::{ContributionKind, ThemeContribution};
use crate::support::error::{Error, Result};

mod assets;
mod includes;
mod split;
#[cfg(test)]
mod tests;

use assets::{assets, copied_themes, Assets, Reach};
use split::{split, view_ids, Part};

/// The folder, in the installed extension, that holds the companions and their plan.
pub(super) const HOT_FOLDER: &str = "vscode-svelte-hot";
/// The list the loader follows.
const PLAN_FILE: &str = "plan.json";
/// What a companion's name adds to the extension's, before the part.
const NAME_MARK: &str = "-hot-";
/// The version of every companion: its name already tells one content from another.
const COMPANION_VERSION: &str = "0.0.1";
const ENGINE: &str = "^1.74.0";
/// The part that makes VS Code apply the color theme again, which a new color needs.
const RESTYLE_PART: &str = "restyle";
/// The scope of the color customizations that part contributes: the name of no theme.
const NO_THEME: &str = "[vscode-svelte-restyle]";
/// The manifest's keys the running extension keeps as installed: what it is, what VS Code runs of it,
/// and the contributions, which the plan holds on their own.
const KEPT_KEYS: [&str; 7] = [
    "name",
    "publisher",
    "version",
    "main",
    "activationEvents",
    "contributes",
    "__metadata",
];
/// What the manifest's translations are named like.
const TRANSLATION_PREFIX: &str = "package.nls";

/// One companion, as the loader reads it.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Companion {
    pub(crate) id: String,
    pub(crate) version: &'static str,
    pub(crate) location: PathBuf,
    /// The views it contributes, shown again after it is swapped.
    views: Vec<String>,
    /// The theme files VS Code reads again once touched, after it is added.
    touch: Vec<PathBuf>,
    /// Whether it is added only after the others took effect.
    is_after_others: bool,
}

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

/// What the companions are made from.
struct Source<'a> {
    root: &'a Path,
    hot: PathBuf,
    identity: &'a Identity,
    manifest: &'a Manifest,
    /// The manifest's translation files, read once for every part that names one.
    translations: OnceLock<Vec<PathBuf>>,
}

/// Letters, digits and dashes, as an extension's name takes them.
fn slug(text: &str) -> String {
    text.chars()
        .map(|next| {
            if next.is_ascii_alphanumeric() {
                next.to_ascii_lowercase()
            } else {
                '-'
            }
        })
        .collect()
}

/// The translation files of the manifest's texts.
fn translations(root: &Path) -> Vec<PathBuf> {
    let mut found: Vec<PathBuf> = fs::read_dir(root)
        .into_iter()
        .flatten()
        .flatten()
        .map(|entry| entry.file_name())
        .filter(|name| {
            name.to_str()
                .is_some_and(|name| name.starts_with(TRANSLATION_PREFIX))
        })
        .map(PathBuf::from)
        .collect();
    found.sort();
    found
}

/// A hash of what only another folder brings to VS Code, with the bytes it read to make it, so
/// the copy reads none of them again.
fn fingerprint<'a>(
    root: &Path,
    contributes: &Map<String, Value>,
    named: &'a Assets,
) -> Result<(u64, BTreeMap<&'a Path, Vec<u8>>)> {
    let mut hasher = Xxh3::new();
    hasher.update(&serde_json::to_vec(contributes).map_err(Error::Encode)?);
    let mut read = BTreeMap::new();
    for (file, reach) in named {
        if *reach == Reach::NewFolder {
            let path = root.join(file);
            let bytes = fs::read(&path).map_err(Error::on("cannot read", &path))?;
            hasher.update(file.as_os_str().as_encoded_bytes());
            hasher.update(&bytes);
            read.insert(file.as_path(), bytes);
        }
    }
    Ok((hasher.digest(), read))
}

/// Whether any key or string in `contributes` holds a `%`, as a `%key%` to translate does.
fn mentions_translation(contributes: &Map<String, Value>) -> bool {
    let mut pending: Vec<&Value> = Vec::new();
    let mut entries = Some(contributes);
    loop {
        if let Some(map) = entries.take() {
            if map.keys().any(|key| key.contains('%')) {
                return true;
            }
            pending.extend(map.values());
        }
        let Some(next) = pending.pop() else {
            return false;
        };
        match next {
            Value::String(text) if text.contains('%') => return true,
            Value::Array(items) => pending.extend(items),
            Value::Object(map) => entries = Some(map),
            _ => {}
        }
    }
}

/// Points each color theme at its source file and flags every theme watched; returns the theme
/// files of the folder to touch.
fn watch_themes(contributes: &mut Map<String, Value>, root: &Path, folder: &Path) -> Vec<PathBuf> {
    let touched = copied_themes(root, contributes)
        .into_iter()
        .map(|file| folder.join(file))
        .collect();
    for kind in ThemeContribution::ALL {
        let themes = contributes
            .get_mut(kind.key())
            .and_then(Value::as_array_mut);
        for theme in themes
            .into_iter()
            .flatten()
            .filter_map(Value::as_object_mut)
        {
            let is_color = kind == ThemeContribution::Themes;
            if let Some(path) = theme
                .get("path")
                .and_then(Value::as_str)
                .filter(|_| is_color)
            {
                let target = uri_relative(folder, &vscode_sources::normalize(&root.join(path)));
                theme.insert("path".into(), target.into());
            }
            theme.insert("_watch".into(), true.into());
        }
    }
    touched
}

impl Source<'_> {
    fn name(&self, part: &str, hash: u64) -> String {
        format!(
            "{}{NAME_MARK}{}-{hash:016x}",
            self.identity.name,
            slug(part)
        )
    }

    fn manifest_of(&self, name: &str, part: &str, contributes: &Map<String, Value>) -> Value {
        let title = self
            .manifest
            .get("displayName")
            .and_then(Value::as_str)
            .unwrap_or(&self.identity.name);
        let mut manifest = json!({
            "name": name,
            "publisher": self.identity.publisher,
            "version": COMPANION_VERSION,
            "displayName": format!("{title} (dev: {part})"),
            "engines": { "vscode": ENGINE },
            "contributes": contributes
        });
        let proposals = self.manifest.get("enabledApiProposals");
        if let (Some(proposals), Some(manifest)) = (proposals, manifest.as_object_mut()) {
            manifest.insert("enabledApiProposals".into(), proposals.clone());
        }
        manifest
    }

    /// Writes the companion of `part` where it differs, and returns how the plan names it.
    fn write(&self, part: Part) -> Result<Companion> {
        let Part {
            name: part,
            mut contributes,
        } = part;
        let mut named = assets(self.root, &contributes);
        if mentions_translation(&contributes) {
            let files = self.translations.get_or_init(|| translations(self.root));
            named.extend(files.iter().map(|file| (file.clone(), Reach::NewFolder)));
        }
        let (hash, read) = fingerprint(self.root, &contributes, &named)?;
        let folder = self.hot.join(format!("{}-{hash:016x}", slug(&part)));
        for file in named.keys() {
            let target = folder.join(file);
            match read.get(file.as_path()) {
                Some(bytes) => write_if_different(&target, bytes)?,
                None => copy_if_different(&self.root.join(file), &target)?,
            };
        }
        let views = view_ids(&contributes);
        let touch = watch_themes(&mut contributes, self.root, &folder);
        let name = self.name(&part, hash);
        let mut text = serde_json::to_string_pretty(&self.manifest_of(&name, &part, &contributes))
            .map_err(Error::Encode)?;
        text.push('\n');
        write_if_different(&folder.join(vscode_sources::MANIFEST_FILE), text.as_bytes())?;
        Ok(Companion {
            id: format!("{}.{name}", self.identity.publisher),
            version: COMPANION_VERSION,
            location: folder,
            views,
            touch,
            is_after_others: false,
        })
    }

    /// The part that has VS Code apply the color theme again, new for each set of colors.
    fn restyle(&self, colors: &Companion) -> Result<Companion> {
        let revision = colors.id.clone();
        let mut contributes = Map::new();
        contributes.insert(
            "configurationDefaults".into(),
            json!({ "workbench.colorCustomizations": { NO_THEME: { "vscodeSvelte": revision } } }),
        );
        let part = Part {
            name: RESTYLE_PART.to_owned(),
            contributes,
        };
        let companion = self.write(part)?;
        Ok(Companion {
            is_after_others: true,
            ..companion
        })
    }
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
        .get("contributes")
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
            .filter(|(key, _)| !KEPT_KEYS.contains(&key.as_str()))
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
