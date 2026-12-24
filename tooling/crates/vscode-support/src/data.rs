//! What the table is made of: the web's own data (`web-features`), and the curated map
//! (`scripts/support/map/*.json`), which is compiled in.

use std::collections::HashMap;

use indexmap::IndexMap;
use serde::de::IgnoredAny;
use serde::{Deserialize, Serialize};

use crate::error::{Error, Result};

const ROWS: &str = include_str!("../../../../scripts/support/map/rows.json");
const LINKS: &str = include_str!("../../../../scripts/support/map/proposals.json");
const SNAPSHOT: &str = include_str!("../../../../scripts/support/map/proposals-snapshot.json");
/// The manifest `vscode-svelte init` writes, whose `engines.vscode` is the oldest VS Code that the
/// table is about.
const SCAFFOLDED: &str = include_str!("../../vscode-scaffold/template/package.json.tpl");

/// The languages the table is about, with the first part of their keys in MDN's data.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Language {
    JavaScript,
    Css,
}

impl Language {
    /// The order a feature of both is looked at in.
    const ALL: [Self; 2] = [Self::JavaScript, Self::Css];

    const fn key(self) -> &'static str {
        match self {
            Self::JavaScript => "javascript.",
            Self::Css => "css.",
        }
    }
}

/// What the framework does for an engine that lacks a feature.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Answer {
    /// The build writes what the older engine runs.
    Compiled,
    /// Code of the framework stands in for it.
    Polyfilled,
    /// Nothing: it stays as written, and works from the first VS Code that has it.
    AsWritten,
    /// Nothing either, and every VS Code has a part of it, which the row names.
    InPart,
}

/// What the map says of a feature.
#[derive(Debug, Clone)]
pub(crate) struct Row {
    pub(crate) answer: Answer,
    /// How it is done, or what an older VS Code makes of it.
    pub(crate) why: String,
    /// The tests that prove it, from the repository's root.
    pub(crate) proof: Vec<String>,
}

/// The same row for each of the space separated `features`.
#[derive(Debug, Deserialize)]
#[serde(deny_unknown_fields)]
struct RowGroup {
    features: String,
    answer: Answer,
    why: String,
    #[serde(default)]
    proof: Vec<String>,
}

/// A finished proposal of TC39.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Finished {
    pub(crate) name: String,
    /// The year of the `ECMAScript` it is in.
    pub(crate) edition: u32,
}

/// TC39's list of finished proposals, as it was when it was read.
#[derive(Debug, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct Snapshot {
    pub(crate) source: String,
    /// The day it was read.
    pub(crate) read: String,
    pub(crate) finished: Vec<Finished>,
}

/// Where a proposal's engines are known from.
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub(crate) enum Origin {
    /// The id of a feature of `web-features`.
    Feature(String),
    /// `web-features` has no feature for it, so the map names it.
    Own {
        id: String,
        /// The first Chrome that has it, or none.
        chrome: Option<u32>,
    },
}

impl Origin {
    pub(crate) fn id(&self) -> &str {
        match self {
            Self::Feature(id) | Self::Own { id, .. } => id,
        }
    }
}

/// Which feature a finished proposal is.
#[derive(Debug, Deserialize)]
pub(crate) struct Link {
    pub(crate) proposal: String,
    #[serde(flatten)]
    pub(crate) origin: Origin,
}

/// The curated map.
#[derive(Debug)]
pub(crate) struct Map {
    /// Each row with the id of its feature.
    pub(crate) rows: Vec<(String, Row)>,
    pub(crate) links: Vec<Link>,
    pub(crate) snapshot: Snapshot,
}

/// A feature of the web.
#[derive(Debug, Clone)]
pub(crate) struct WebFeature {
    pub(crate) name: String,
    pub(crate) language: Language,
    /// The first Chrome that has all of it.
    pub(crate) chrome: Option<u32>,
    /// The first Chrome that has each part of it.
    pub(crate) parts: Vec<Option<u32>>,
    /// Whether the standard has dropped it.
    pub(crate) is_discouraged: bool,
}

/// A browser's version as the data has it: `"138"`, or `"≤18"` for one that is not known exactly.
#[derive(Debug, Clone, Copy, Deserialize)]
#[serde(try_from = "String")]
struct ChromeVersion(u32);

impl TryFrom<String> for ChromeVersion {
    type Error = String;

    fn try_from(text: String) -> std::result::Result<Self, Self::Error> {
        text.trim_start_matches('\u{2264}')
            .parse()
            .map(Self)
            .map_err(|_| format!("{text} is not a version of Chrome"))
    }
}

#[derive(Debug, Default, Deserialize)]
struct Support {
    chrome: Option<ChromeVersion>,
}

impl Support {
    fn chrome(&self) -> Option<u32> {
        self.chrome.map(|ChromeVersion(version)| version)
    }
}

#[derive(Debug, Deserialize)]
struct PartStatus {
    support: Support,
}

#[derive(Debug, Default, Deserialize)]
#[serde(default)]
struct Status {
    support: Support,
    by_compat_key: HashMap<String, PartStatus>,
}

/// An entry of `web-features`, which is a feature or a pointer to others.
#[derive(Debug, Deserialize)]
struct Entry {
    kind: String,
    #[serde(default)]
    name: String,
    #[serde(default)]
    status: Status,
    #[serde(default)]
    compat_features: Vec<String>,
    discouraged: Option<IgnoredAny>,
}

#[derive(Debug, Deserialize)]
struct WebData {
    features: IndexMap<String, Entry>,
}

const FEATURE: &str = "feature";

impl Entry {
    fn into_feature(self) -> Option<WebFeature> {
        let is_pointer = self.kind != FEATURE;
        if is_pointer {
            return None;
        }
        let language = Language::ALL.into_iter().find(|language| {
            self.compat_features
                .iter()
                .any(|key| key.starts_with(language.key()))
        })?;
        let parts = self
            .compat_features
            .iter()
            .filter(|key| key.starts_with(language.key()))
            .map(|key| {
                self.status
                    .by_compat_key
                    .get(key)
                    .and_then(|part| part.support.chrome())
            })
            .collect();
        Some(WebFeature {
            chrome: self.status.support.chrome(),
            name: self.name,
            language,
            parts,
            is_discouraged: self.discouraged.is_some(),
        })
    }
}

pub(crate) fn parse<'text, T: Deserialize<'text>>(
    name: &'static str,
    text: &'text str,
) -> Result<T> {
    serde_json::from_str(text).map_err(|source| Error::Data { name, source })
}

/// The features of JavaScript and CSS in the data of `web-features`, by id.
pub(crate) fn web_features(text: &str) -> Result<IndexMap<String, WebFeature>> {
    let WebData { features } = parse("the data.json of web-features", text)?;
    Ok(features
        .into_iter()
        .filter_map(|(id, entry)| Some((id, entry.into_feature()?)))
        .collect())
}

/// The `engines.vscode` of a new extension.
pub(crate) fn scaffolded_range() -> Result<String> {
    #[derive(Deserialize)]
    struct Manifest {
        engines: HashMap<String, String>,
    }
    let Manifest { mut engines } = parse("the scaffold's package.json", SCAFFOLDED)?;
    Ok(engines.remove("vscode").unwrap_or_default())
}

impl Map {
    /// Reads the map that is compiled in.
    pub(crate) fn load() -> Result<Self> {
        let groups: Vec<RowGroup> = parse("rows.json", ROWS)?;
        let rows = groups
            .into_iter()
            .flat_map(|group| {
                let row = Row {
                    answer: group.answer,
                    why: group.why,
                    proof: group.proof,
                };
                let ids: Vec<String> = group
                    .features
                    .split_whitespace()
                    .map(str::to_owned)
                    .collect();
                ids.into_iter().map(move |id| (id, row.clone()))
            })
            .collect();
        Ok(Self {
            rows,
            links: parse("proposals.json", LINKS)?,
            snapshot: parse("proposals-snapshot.json", SNAPSHOT)?,
        })
    }
}

#[cfg(test)]
mod tests {
    use crate::data::{web_features, Language};

    #[test]
    fn a_feature_has_the_language_the_version_and_the_parts_of_its_keys() {
        let found = web_features(
            r#"{ "features": {
                "both": { "kind": "feature", "name": "Both", "compat_features": ["css.a", "javascript.b", "api.c"],
                    "status": { "support": { "chrome": "≤18" }, "by_compat_key": {
                        "javascript.b": { "support": { "chrome": "12" } } } } },
                "old": { "kind": "feature", "name": "Old", "compat_features": ["css.a", "css.b"], "discouraged": {},
                    "status": { "support": {}, "by_compat_key": { "css.b": { "support": { "chrome": "3" } } } } },
                "api": { "kind": "feature", "name": "Api", "compat_features": ["api.c"], "status": { "support": {} } },
                "gone": { "kind": "moved", "redirect_target": "old" }
            } }"#,
        )
        .unwrap();
        assert_eq!(found.keys().collect::<Vec<_>>(), ["both", "old"]);
        let both = &found["both"];
        assert_eq!(both.language, Language::JavaScript);
        assert_eq!(
            (both.chrome, both.parts.as_slice()),
            (Some(18), &[Some(12)][..])
        );
        let old = &found["old"];
        assert!(old.is_discouraged && !both.is_discouraged);
        assert_eq!(
            (old.chrome, old.parts.as_slice()),
            (None, &[None, Some(3)][..])
        );
    }
}
