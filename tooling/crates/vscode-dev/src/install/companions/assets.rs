//! The files a part names, which the companion that holds it reads from its own folder.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use serde_json::{Map, Value};
use vscode_sources::{normalize, read_jsonc};

use crate::install::companions::uri::uri_relative;
use crate::install::manifest::contributed::strings_in;
use crate::support::contributions::{ContributionKind, ThemeContribution};
use crate::support::entries::{plugin_entry, EntryKind};
use crate::support::names::key;

/// The flag VS Code takes on a contributed theme to watch its file.
const WATCH_FLAG: &str = "_watch";

/// Whether a change of the file makes another companion, or reaches the one there is.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(super) enum Reach {
    /// VS Code reads it once, by its URL: a change takes a companion of another folder.
    NewFolder,
    /// VS Code, or the dev loop's side bundles, take a change where it is.
    InPlace,
}

/// The files a part names, relative to the extension folder.
pub(super) type Assets = BTreeMap<PathBuf, Reach>;

/// `text` as a file of `root`, relative to it, when it names one inside.
fn file_in(root: &Path, base: &Path, text: &str) -> Option<PathBuf> {
    let file = normalize(&base.join(text));
    let relative = file.strip_prefix(root).ok()?;
    file.is_file().then(|| relative.to_path_buf())
}

/// The files an icon or product icon theme file names, from the folder it is in.
fn theme_files(root: &Path, theme: &Path) -> Vec<PathBuf> {
    let document: Value = read_jsonc(theme);
    let mut strings = Vec::new();
    strings_in(&document, &mut strings);
    let folder = theme.parent().unwrap_or(root);
    strings
        .into_iter()
        .filter_map(|text| file_in(root, folder, text))
        .collect()
}

/// The files in the folder of `bundle`, which it imports and is told of its versions by.
fn beside(root: &Path, bundle: &Path) -> impl Iterator<Item = PathBuf> {
    let folder = bundle.parent().unwrap_or(bundle).to_path_buf();
    fs::read_dir(root.join(&folder))
        .into_iter()
        .flatten()
        .flatten()
        .filter(|entry| entry.path().is_file())
        .map(move |entry| folder.join(entry.file_name()))
}

/// The files of the plugins `value` names, which tsserver resolves from the folder of the extension
/// that contributes them. A plugin takes a new implementation where it is.
fn plugins<'a>(root: &'a Path, value: &'a Value) -> impl Iterator<Item = PathBuf> + 'a {
    value
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|plugin| plugin.get(key::NAME).and_then(Value::as_str))
        .flat_map(move |name| beside(root, Path::new(&plugin_entry(name))))
}

/// The theme files of `contributes` that are copied beside their assets, relative to the extension
/// folder. A color theme is none: it stays where it is, where VS Code watches it.
pub(super) fn copied_themes(root: &Path, contributes: &Map<String, Value>) -> Vec<PathBuf> {
    [
        ThemeContribution::IconThemes,
        ThemeContribution::ProductIconThemes,
    ]
    .into_iter()
    .filter_map(|kind| contributes.get(kind.key()).and_then(Value::as_array))
    .flatten()
    .filter_map(|theme| theme.get(key::PATH).and_then(Value::as_str))
    .filter_map(|path| file_in(root, root, path))
    .collect()
}

/// What the part `contributes` of the extension in `root` names.
pub(super) fn assets(root: &Path, contributes: &Map<String, Value>) -> Assets {
    let mut named = Assets::new();
    for theme in copied_themes(root, contributes) {
        for file in theme_files(root, &root.join(&theme)) {
            named.insert(file, Reach::NewFolder);
        }
        named.insert(theme, Reach::InPlace);
    }
    for (key, value) in contributes {
        if ThemeContribution::named(key).is_some() {
            continue;
        }
        let is_plugin_list = key == ContributionKind::TypeScriptServerPlugins.key();
        if is_plugin_list {
            named.extend(plugins(root, value).map(|file| (file, Reach::InPlace)));
            continue;
        }
        let mut strings = Vec::new();
        strings_in(value, &mut strings);
        for file in strings
            .into_iter()
            .filter_map(|text| file_in(root, root, text))
        {
            let is_side_bundle = file
                .to_str()
                .and_then(EntryKind::of_output)
                // A file a manifest names in a dependency is no plugin of ours
                .is_some_and(|kind| kind != EntryKind::TypeScriptPlugin);
            if is_side_bundle {
                named.extend(beside(root, &file).map(|file| (file, Reach::InPlace)));
                continue;
            }
            named.insert(file, Reach::NewFolder);
        }
    }
    named
}

/// Points each color theme at its source file and flags every theme watched; returns the theme
/// files of the folder to touch.
pub(super) fn watch_themes(
    contributes: &mut Map<String, Value>,
    root: &Path,
    folder: &Path,
) -> Vec<PathBuf> {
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
                .get(key::PATH)
                .and_then(Value::as_str)
                .filter(|_| is_color)
            {
                let target = uri_relative(folder, &normalize(&root.join(path)));
                theme.insert(key::PATH.into(), target.into());
            }
            theme.insert(WATCH_FLAG.into(), true.into());
        }
    }
    touched
}
