//! The catalogs in `_locales`, checked against each other, the manifest and the sources.

use std::collections::{BTreeMap, BTreeSet};
use std::fmt::{self, Display, Formatter};
use std::fs;
use std::path::{Path, PathBuf};

use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};
use vscode_sources::{MANIFEST_FILE, NODE_MODULES};

use crate::support::error::Result;
use crate::support::schema;
use crate::watching::contents::files_under;

mod scan;
pub(crate) mod sync;
#[cfg(test)]
mod tests;

const LOCALES_FOLDER: &str = "_locales";
const MESSAGES_FILE: &str = "messages.json";
const DEFAULT_LOCALE_KEY: &str = "default_locale";
const SOURCE_EXTENSIONS: [&str; 9] = [
    "ts", "js", "svelte", "cjs", "mjs", "cts", "mts", "tsx", "jsx",
];
/// Folders whose sources are not the extension's own, besides those whose name starts with a dot.
const SKIPPED_FOLDERS: [&str; 3] = [NODE_MODULES, "dist", LOCALES_FOLDER];

/// What is wrong with a key of a locale.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum Reason {
    Missing,
    Extra,
    Unused,
    UnknownReference,
    Placeholders,
}

/// A locale as chrome.i18n spells it: `en-US` and `en_US` are the same, with an underscore, as
/// `normalizeLocale` of `src/i18n/syntax/locale.ts` has it.
#[derive(Debug, Default, Clone, PartialEq, Eq, PartialOrd, Ord, Serialize, Deserialize)]
#[serde(from = "String")]
pub(crate) struct Locale(String);

impl From<String> for Locale {
    fn from(written: String) -> Self {
        let unified = written.replace('-', "_");
        let mut parts = unified.split('_');
        let language = parts.next().unwrap_or_default().to_lowercase();
        Self(match parts.next() {
            Some(region) => format!("{language}_{}", region.to_uppercase()),
            None => language,
        })
    }
}

impl Display for Locale {
    fn fmt(&self, formatter: &mut Formatter<'_>) -> fmt::Result {
        formatter.write_str(&self.0)
    }
}

#[derive(Debug, PartialEq, Eq, Serialize)]
pub(crate) struct Problem {
    pub(crate) locale: Locale,
    pub(crate) key: String,
    pub(crate) reason: Reason,
}

/// What [`report`] finds.
#[derive(Debug, Serialize)]
pub(crate) struct Report {
    pub(crate) problems: Vec<Problem>,
    /// The keys the manifest refers to, which its translations are written with.
    pub(crate) references: Vec<String>,
}

#[derive(Deserialize)]
struct Placeholder {
    #[serde(rename = "content")]
    _content: String,
}

#[derive(Deserialize)]
struct Entry {
    #[serde(rename = "message")]
    _message: String,
    #[serde(default)]
    placeholders: BTreeMap<String, Placeholder>,
}

/// What the check reads of the manifest: the default locale, and the rest, for its references.
#[derive(Deserialize)]
pub(super) struct Manifest {
    pub(super) default_locale: Option<Locale>,
    #[serde(flatten)]
    others: Map<String, Value>,
}

/// A locale's messages, by key: the names of each one's placeholders, as compared.
type Catalog = BTreeMap<String, BTreeSet<String>>;

fn read_catalog(file: &Path) -> Result<Catalog> {
    let entries: BTreeMap<String, Entry> = schema::read_file(file)?;
    Ok(entries
        .into_iter()
        .map(|(key, entry)| {
            let names = entry.placeholders.keys().map(|name| name.to_lowercase());
            (key, names.collect())
        })
        .collect())
}

/// The `messages.json` of each locale of the extension in `root`.
fn catalog_files(root: &Path) -> Vec<(Locale, PathBuf)> {
    let Ok(entries) = fs::read_dir(root.join(LOCALES_FOLDER)) else {
        return Vec::new();
    };
    entries
        .flatten()
        .filter_map(|folder| {
            let file = folder.path().join(MESSAGES_FILE);
            let locale = Locale::from(folder.file_name().to_string_lossy().into_owned());
            file.is_file().then_some((locale, file))
        })
        .collect()
}

/// The catalogs of the extension in `root` by locale, each read in parallel.
fn catalogs(root: &Path) -> Result<BTreeMap<Locale, Catalog>> {
    catalog_files(root)
        .into_par_iter()
        .map(|(locale, file)| read_catalog(&file).map(|catalog| (locale, catalog)))
        .collect()
}

fn is_own_source(relative: &Path) -> bool {
    let is_source = relative
        .extension()
        .is_some_and(|found| SOURCE_EXTENSIONS.iter().any(|name| found == *name));
    let is_skipped = relative
        .parent()
        .into_iter()
        .flat_map(Path::components)
        .filter_map(|part| part.as_os_str().to_str())
        .any(|name| name.starts_with('.') || SKIPPED_FOLDERS.contains(&name));
    is_source && !is_skipped
}

/// The keys the sources ask `getMessage` for, by string literal; each file is scanned in
/// parallel.
fn used_in_sources(root: &Path) -> BTreeSet<String> {
    files_under(root)
        .into_par_iter()
        .filter(|file| file.strip_prefix(root).is_ok_and(is_own_source))
        .flat_map_iter(|file| {
            let text = fs::read_to_string(file).unwrap_or_default();
            scan::message_keys(&text)
        })
        .collect()
}

fn problem(locale: &Locale, key: &str, reason: Reason) -> Problem {
    Problem {
        locale: locale.clone(),
        key: key.to_owned(),
        reason,
    }
}

/// What a locale's catalog lacks, has beyond, or spells differently from the default's.
fn locale_problems<'a>(
    locale: &'a Locale,
    catalog: &'a Catalog,
    fallback: &'a Catalog,
) -> impl Iterator<Item = Problem> + 'a {
    let lacking = fallback.iter().filter_map(move |(key, names)| {
        let reason = match catalog.get(key) {
            None => Reason::Missing,
            Some(translated) if translated != names => Reason::Placeholders,
            Some(_) => return None,
        };
        Some(problem(locale, key, reason))
    });
    let beyond = catalog
        .keys()
        .filter(|key| !fallback.contains_key(*key))
        .map(move |key| problem(locale, key, Reason::Extra));
    lacking.chain(beyond)
}

/// Everything wrong with the catalogs of the extension in `root`: a key a locale lacks or has
/// beyond the default's, a placeholder set that differs, a `__MSG_x__` or `%x%` without a key,
/// and a default key nothing uses (the manifest and `getMessage` calls are the users).
pub(crate) fn report(root: &Path) -> Result<Report> {
    let Manifest {
        default_locale,
        others,
    } = schema::read_file(&root.join(MANIFEST_FILE))?;
    let references = scan::manifest_references(others.values());
    let catalogs = catalogs(root)?;
    let fallback = default_locale
        .as_ref()
        .and_then(|locale| Some((locale, catalogs.get(locale)?)));
    let Some((default_locale, fallback)) = fallback else {
        let locale = default_locale.unwrap_or_default();
        let missing =
            (!catalogs.is_empty()).then(|| problem(&locale, DEFAULT_LOCALE_KEY, Reason::Missing));
        return Ok(Report {
            problems: missing.into_iter().collect(),
            references,
        });
    };
    let mut problems: Vec<Problem> = catalogs
        .iter()
        .flat_map(|(locale, catalog)| locale_problems(locale, catalog, fallback))
        .collect();
    let unknown = references.iter().filter(|key| !fallback.contains_key(*key));
    problems.extend(unknown.map(|key| problem(default_locale, key, Reason::UnknownReference)));
    let used = used_in_sources(root);
    let unused = fallback
        .keys()
        .filter(|key| !used.contains(*key) && !references.contains(key));
    problems.extend(unused.map(|key| problem(default_locale, key, Reason::Unused)));
    Ok(Report {
        problems,
        references,
    })
}
