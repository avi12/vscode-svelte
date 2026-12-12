//! The curated rows joined with what is enumerated and what is exported.

use std::collections::HashSet;

use indexmap::IndexSet;

use crate::data::{words, ChromeArea, Counterpart, Mapping, Row, Tier};
use crate::enumerate::web::Globals;
use crate::error::{Error, Result};

/// What a row says of how far the package implements it.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub(crate) enum Status {
    Implemented,
    PageBridge,
    Native,
    InProgress,
    Missing,
    AsIs,
}

impl Status {
    /// The order the summary lists them in.
    pub(crate) const ALL: [Self; 6] = [
        Self::Implemented,
        Self::PageBridge,
        Self::Native,
        Self::InProgress,
        Self::Missing,
        Self::AsIs,
    ];

    pub(crate) const fn label(self) -> &'static str {
        match self {
            Self::Implemented => "implemented",
            Self::PageBridge => "page bridge only",
            Self::Native => "native in host",
            Self::InProgress => "in progress",
            Self::Missing => "not yet",
            Self::AsIs => "as is",
        }
    }
}

const PAGE_BRIDGE_CLAIM: &str = "window.";
const CHROME_CLAIMS: [&str; 2] = ["web.chrome.", "page.chrome."];
/// The claim that a web namespace is exported, and the prefix of the claims of its members.
const WEB_CHROME: &str = "web.chrome";

/// The exports a row claims.
pub(crate) fn claims_of(has: Option<&str>) -> impl Iterator<Item = &str> {
    words(has)
}

/// Whether a claim is of `chrome.*` and not of a web standard.
pub(crate) fn is_chrome_entry(claim: &str) -> bool {
    CHROME_CLAIMS.iter().any(|prefix| claim.starts_with(prefix))
}

/// What a row claims that `src/web` implements, apart from the page bridge.
pub(crate) fn implementations_of(row: &Row) -> Vec<&str> {
    claims_of(row.has.as_deref())
        .filter(|claim| !claim.starts_with(PAGE_BRIDGE_CLAIM))
        .collect()
}

pub(crate) fn status_of(row: &Row) -> Status {
    let claims: Vec<&str> = claims_of(row.has.as_deref()).collect();
    if claims
        .iter()
        .any(|claim| !claim.starts_with(PAGE_BRIDGE_CLAIM))
    {
        return Status::Implemented;
    }
    if !claims.is_empty() {
        return Status::PageBridge;
    }
    let is_as_is = row.tier == Tier::AsIs;
    if is_as_is {
        return Status::AsIs;
    }
    if row.is_native {
        Status::Native
    } else {
        Status::Missing
    }
}

/// A web global and what answers it.
#[derive(Debug)]
pub(crate) struct Classified {
    pub(crate) name: String,
    /// The index of the first exclusion it matches.
    pub(crate) exclusion: Option<usize>,
    /// The indexes of the areas it matches, none when it is excluded.
    pub(crate) areas: Vec<usize>,
}

/// A `chrome.*` namespace of the snapshot.
#[derive(Debug)]
pub(crate) struct ChromeNamespace {
    pub(crate) namespace: String,
    pub(crate) members: Vec<String>,
    pub(crate) area: Option<ChromeArea>,
    pub(crate) is_started: bool,
    /// How many of its members the package exports.
    pub(crate) implemented: usize,
}

/// Everything the problems and the report are written from.
#[derive(Debug)]
pub(crate) struct Model {
    pub(crate) mapping: Mapping,
    pub(crate) members: IndexSet<String>,
    pub(crate) globals: Globals,
    pub(crate) typescript_version: String,
    pub(crate) classified: Vec<Classified>,
    exported: HashSet<String>,
    pub(crate) chrome_namespaces: Vec<ChromeNamespace>,
}

/// Every claim whose export is looked up: those of the rows and areas, and every `chrome.*`
/// namespace and member of the snapshot.
pub(crate) fn claims(mapping: &Mapping) -> Vec<String> {
    let mut claims: IndexSet<String> = IndexSet::new();
    claims.extend(
        mapping
            .rows
            .iter()
            .flat_map(|mapped| claims_of(mapped.row.has.as_deref()))
            .map(str::to_owned),
    );
    claims.extend(
        mapping
            .areas
            .iter()
            .flat_map(|area| claims_of(area.has.as_deref()))
            .map(str::to_owned),
    );
    for (namespace, members) in &mapping.snapshot.namespaces {
        claims.insert(format!("{WEB_CHROME}.{namespace}"));
        claims.extend(
            words(Some(members)).map(|member| format!("{WEB_CHROME}.{namespace}.{member}")),
        );
    }
    claims.into_iter().collect()
}

fn classify(mapping: &Mapping, name: &str) -> Result<Classified> {
    let matching = |pattern: &fancy_regex::Regex| {
        pattern.is_match(name).map_err(|source| Error::Match {
            name: name.to_owned(),
            source: Box::new(source),
        })
    };
    let mut exclusion = None;
    for (i_rule, rule) in mapping.exclusions.iter().enumerate() {
        if matching(&rule.globals)? {
            exclusion = Some(i_rule);
            break;
        }
    }
    let mut areas = Vec::new();
    if exclusion.is_none() {
        for (i_area, area) in mapping.areas.iter().enumerate() {
            if matching(&area.globals)? {
                areas.push(i_area);
            }
        }
    }
    Ok(Classified {
        name: name.to_owned(),
        exclusion,
        areas,
    })
}

impl Model {
    /// Joins the mapping with the enumerated `members` and `globals`, and the `exported` claims.
    pub(crate) fn build(
        mapping: Mapping,
        enumerated: (IndexSet<String>, Globals, String),
        exported: HashSet<String>,
    ) -> Result<Self> {
        let (members, globals, typescript_version) = enumerated;
        let classified = globals
            .names
            .iter()
            .map(|name| classify(&mapping, name))
            .collect::<Result<Vec<_>>>()?;
        let chrome_namespaces = mapping
            .snapshot
            .namespaces
            .iter()
            .map(|(namespace, list)| {
                let members: Vec<String> = words(Some(list)).map(str::to_owned).collect();
                let implemented = members
                    .iter()
                    .filter(|member| {
                        exported.contains(&format!("{WEB_CHROME}.{namespace}.{member}"))
                    })
                    .count();
                ChromeNamespace {
                    area: mapping.chrome_areas.get(namespace).cloned(),
                    is_started: exported.contains(&format!("{WEB_CHROME}.{namespace}")),
                    namespace: namespace.clone(),
                    members,
                    implemented,
                }
            })
            .collect();
        Ok(Self {
            mapping,
            members,
            globals,
            typescript_version,
            classified,
            exported,
            chrome_namespaces,
        })
    }

    pub(crate) fn is_exported(&self, claim: &str) -> bool {
        self.exported.contains(claim)
    }
}

impl ChromeNamespace {
    /// Whether VS Code has a counterpart of it.
    pub(crate) fn has_vscode_counterpart(&self) -> bool {
        self.area
            .as_ref()
            .is_some_and(|area| area.counterpart == Counterpart::Vscode)
    }
}

#[cfg(test)]
mod tests {
    use crate::data::{Row, Tier};
    use crate::model::{status_of, Status};

    fn row(tier: Tier, has: Option<&str>, is_native: bool) -> Row {
        Row {
            tier,
            api: None,
            why: None,
            has: has.map(str::to_owned),
            is_native,
        }
    }

    #[test]
    fn a_claim_outside_the_page_bridge_is_an_implementation() {
        let both = row(Tier::Web, Some("window.a web.b"), false);
        assert_eq!(status_of(&both), Status::Implemented);
    }

    #[test]
    fn page_bridge_claims_alone_are_the_bridge_only() {
        let bridge = row(Tier::AsIs, Some("window.a"), false);
        assert_eq!(status_of(&bridge), Status::PageBridge);
    }

    #[test]
    fn without_claims_the_tier_and_the_host_decide() {
        assert_eq!(status_of(&row(Tier::AsIs, None, false)), Status::AsIs);
        assert_eq!(status_of(&row(Tier::Web, None, true)), Status::Native);
        assert_eq!(status_of(&row(Tier::Chrome, None, false)), Status::Missing);
    }
}
