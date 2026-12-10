//! The files an installed extension holds in its own folder: those its manifest names, which the
//! running code may read there, and the translations VS Code looks for beside it. Of what the
//! contributions name, VS Code reads the companions' copies.

use std::collections::BTreeMap;
use std::fs;
use std::path::{Path, PathBuf};

use rayon::prelude::*;
use serde::Deserialize;
use serde_json::Value;
use vscode_sources::{normalize, MANIFEST_FILE};

use crate::install::files::copy_if_different;
use crate::install::manifest::Manifest;
use crate::support::contributions::ThemeContribution;
use crate::support::error::{Error, Result};
use crate::support::names::{key, TRANSLATION_PREFIX};
use crate::support::schema;
use crate::watching::contents::files_under;

/// The translations of the manifest's texts: `package.nls.json` and `package.nls.<locale>.json`.
const TRANSLATION_SUFFIX: &str = ".json";
/// What the extension's detail page shows.
const DETAIL_FILES: [&str; 3] = ["README.md", "CHANGELOG.md", "LICENSE"];

/// What names files: the icon, the translations' folder, and the contributions, whose shapes are
/// VS Code's own and many, so every string in them is a candidate.
#[derive(Deserialize)]
struct Naming {
    icon: Option<String>,
    l10n: Option<String>,
    #[serde(default)]
    contributes: BTreeMap<String, Value>,
}

/// Every string anywhere in `value`.
pub(in crate::install) fn strings_in<'a>(value: &'a Value, strings: &mut Vec<&'a str>) {
    let mut pending = vec![value];
    while let Some(next) = pending.pop() {
        match next {
            Value::String(text) => strings.push(text),
            Value::Array(items) => pending.extend(items),
            Value::Object(entries) => pending.extend(entries.values()),
            Value::Null | Value::Bool(_) | Value::Number(_) => {}
        }
    }
}

/// Whether `value` holds a `%key%`, which VS Code translates only as a whole string.
fn names_translation(value: &Value) -> bool {
    let mut strings = Vec::new();
    strings_in(value, &mut strings);
    strings
        .iter()
        .any(|text| text.len() > 2 && text.starts_with('%') && text.ends_with('%'))
}

pub(in crate::install) fn is_manifest_translation(name: &str) -> bool {
    let middle = name
        .strip_prefix(TRANSLATION_PREFIX)
        .and_then(|rest| rest.strip_suffix(TRANSLATION_SUFFIX));
    middle.is_some_and(|middle| {
        middle.is_empty()
            || middle.strip_prefix('.').is_some_and(|locale| {
                !locale.is_empty()
                    && locale
                        .bytes()
                        .all(|byte| byte.is_ascii_alphanumeric() || byte == b'_' || byte == b'-')
            })
    })
}

/// The manifest's translation files, relative to `root`.
fn manifest_translations(root: &Path) -> Vec<PathBuf> {
    fs::read_dir(root).map_or_else(
        |_| Vec::new(),
        |entries| {
            entries
                .flatten()
                .map(|entry| entry.file_name())
                .filter(|name| name.to_str().is_some_and(is_manifest_translation))
                .map(PathBuf::from)
                .collect()
        },
    )
}

/// The files of the `l10n` folder, relative to `root`.
fn bundles(root: &Path, l10n: Option<&str>) -> Vec<PathBuf> {
    l10n.map_or_else(Vec::new, |folder| files_under(&root.join(folder)))
        .into_iter()
        .filter_map(|file| file.strip_prefix(root).ok().map(Path::to_path_buf))
        .collect()
}

/// Copies each of `relatives` from `root` into `folder` where it differs, each in parallel;
/// returns whether any did.
fn copy(folder: &Path, root: &Path, relatives: Vec<PathBuf>) -> Result<bool> {
    // By target, so no two threads write one file
    let copies: BTreeMap<PathBuf, PathBuf> = relatives
        .into_iter()
        .filter_map(|relative| {
            let file = normalize(&root.join(&relative));
            let is_inside = file != root && file.starts_with(root);
            is_inside.then(|| (normalize(&folder.join(&relative)), file))
        })
        .collect();
    copies
        .par_iter()
        .filter(|(_, file)| file.is_file())
        .map(|(target, file)| copy_if_different(file, target))
        .try_reduce(|| false, |one, other| Ok(one || other))
}

/// Copies the files `source`, the manifest of `root`, names, other than themes, where they differ
/// from those in `folder`; returns whether one VS Code reads of the extension itself did, which
/// takes a window reload: its icon, and the translations its own texts name. The `l10n` bundles do
/// not: the loader answers `vscode.l10n` from the sources.
pub(in crate::install) fn sync(folder: &Path, root: &Path, source: &Manifest) -> Result<bool> {
    let Naming {
        icon,
        l10n,
        contributes,
    } = schema::parse(Value::Object(source.clone()))
        .map_err(|reason| Error::invalid(&root.join(MANIFEST_FILE), reason))?;
    let mut named = Vec::new();
    let kept = contributes
        .iter()
        .filter(|(kind, _)| ThemeContribution::named(kind).is_none());
    for (_, contribution) in kept {
        strings_in(contribution, &mut named);
    }
    let is_own_translated = source
        .iter()
        .filter(|(name, _)| *name != key::CONTRIBUTES)
        .any(|(_, value)| names_translation(value));
    let mut own: Vec<PathBuf> = icon.into_iter().map(PathBuf::from).collect();
    let mut others: Vec<PathBuf> = named.into_iter().map(PathBuf::from).collect();
    // The detail page reads them each time it opens
    others.extend(DETAIL_FILES.map(PathBuf::from));
    others.extend(bundles(root, l10n.as_deref()));
    if is_own_translated {
        own.extend(manifest_translations(root));
    } else {
        others.extend(manifest_translations(root));
    }
    copy(folder, root, others)?;
    copy(folder, root, own)
}
